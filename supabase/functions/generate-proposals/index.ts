import { briefDirective } from "../_shared/dinner-brief.ts";
import { z } from "https://deno.land/x/zod@v3.23.8/mod.ts";
import { chat } from "../_shared/openrouter.ts";
import { MODELS } from "../_shared/openrouter.ts";
import {
  buildProposalsSystemPrompt,
  buildProposalsUserPrompt,
} from "../_shared/prompts/proposals.ts";
import {
  ProposalsEnvelope,
  ProposalsEnvelopeJsonSchema,
} from "../_shared/schema.ts";
import { serviceClient } from "../_shared/supabase.ts";
import { prepareProposal, type PreflightOptions } from "./preflight.ts";
import { stripCodeFences } from "../_shared/partial-parser.ts";
import {
  dbRowToClientRecipe,
  toSkeletonInsert,
} from "../_shared/recipe-map.ts";
import { contractFromRow, validateProposalBrief } from "../_shared/fill-contract.ts";
import { firstCacheHitId, readProposalCandidates } from "./cache.ts";
import { failProposalSession } from "./cleanup.ts";
import { logFailure } from "../_shared/diagnostics.ts";
import { errorResponse, ERRORS } from "../_shared/errors.ts";

function clampServes(n: number): number {
  if (!Number.isFinite(n)) return 2;
  return Math.min(16, Math.max(1, Math.round(n)));
}

export async function handleProposals(req: Request, options: PreflightOptions = {}) {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const prepared = await prepareProposal(req, options);
  if (prepared instanceof Response) return prepared;
  if (req.signal.aborted) return errorResponse(ERRORS.GENERATION_FAILED, "Request cancelled.", 503);
  const { userId, tier, context, energyMix, brief, liveCtx } = prepared;
  // Mutations use a separate client: a cancelled write has an unknown outcome.
  const admin = serviceClient();

  // The session row is the quota-counting record — check its insert.
  const { data: session, error: sessionError } = await admin
    .from("generation_sessions")
    .insert({
      user_id: userId,
      flavor_mode: "comfort",
      effort_mode: "standard",
      energy_tier: tier,
      recipe_count: 5,
      voice_context: context ?? null,
      status: "generating",
    })
    .select("id")
    .single();
  if (sessionError) {
    logFailure("generate-proposals", "session_insert", sessionError);
    return errorResponse(
      ERRORS.GENERATION_FAILED,
      "The kitchen is busy — try again in a minute.",
      500,
    );
  }
  const sessionId: string = session.id;

  const serves = clampServes(liveCtx.householdSize);

  // Only this request's inserted rows can be cleaned up, before attempting
  // their private session association. These global recipes may already be
  // readable; after association begins, another fill may be using them.
  const skeletonIds: string[] = [];
  let publicationAttempted = false;

  try {
    // The schema clamps most model drift; if output is still unusable
    // (unparseable JSON, too-few items) re-roll once before surfacing an
    // error — chat() already retries HTTP-level failures internally, so this
    // covers only the 200-but-bad-content case.
    let envelope: z.infer<typeof ProposalsEnvelope> | null = null;
    for (let attempt = 1; attempt <= 2 && !envelope; attempt++) {
      const content = await chat({
        model: MODELS.textDraft(),
        messages: [
          { role: "system", content: buildProposalsSystemPrompt() },
          {
            role: "user",
            content: buildProposalsUserPrompt(liveCtx, energyMix) + "\n" + briefDirective(brief),
          },
        ],
        jsonSchema: ProposalsEnvelopeJsonSchema,
        temperature: 0.85,
        timeoutMs: 30_000,
        costLabel: "proposals",
        // gpt-5.6-* reason by default and burn 355-1622 reasoning tokens, putting
        // the p95 of this call at ~43s. "low" caps it at ~13s with no measured
        // quality loss (2026-07-28 eval, n=6 per arm).
        reasoning: { effort: "low" },
      });

      let raw: unknown;
      try {
        raw = JSON.parse(stripCodeFences(content));
      } catch {
        logFailure("generate-proposals", "invalid_json", undefined, { attempt });
        continue;
      }
      // A genuine safety refusal stands — never re-roll past it.
      const refusal = (raw as { refusal?: unknown } | null)?.refusal;
      if (typeof refusal === "string" && refusal) {
        await failProposalSession(admin, sessionId);
        // The model's own words stay on the server; the app shows ours.
        return errorResponse(ERRORS.VALIDATION, "The kitchen can’t make dinners from that request. Try describing it differently.", 422);
      }
      const result = ProposalsEnvelope.safeParse(raw);
      if (!result.success) {
        logFailure("generate-proposals", "invalid_schema", undefined, { attempt, issues: result.error.issues });
        continue;
      }
      const constraintErrors = result.data.proposals.flatMap(p => {
        const contract = contractFromRow(toSkeletonInsert(p, tier, serves), brief);
        return [
          ...validateProposalBrief(contract),
          // Check the original estimate before contractFromRow clamps it to
          // the tier/brief ceiling. A clamped contract cannot validate the card.
          ...(p.timeMinutes > contract.maxMinutes ? ["Keep the dinner time limit."] : []),
        ];
      });
      if (constraintErrors.length) continue;
      envelope = result.data;
    }
    if (!envelope) {
      await failProposalSession(admin, sessionId);
      return errorResponse(
        ERRORS.VALIDATION,
        "The kitchen produced something odd — try again.",
        422,
      );
    }

    // Reuse a full row only when its proposal and cooking contract match,
    // otherwise insert a skeleton. Keep the 5 ids in proposal order.
    // hookById carries Luna's per-proposal hook through to the response so a
    // cache-hit row missing a hook (pre-existing full rows never had one)
    // still renders one. skeletonIds tracks only rows this request inserted
    // — never cache hits — so a mid-loop failure can clean up just those.
    const ids: string[] = new Array(envelope.proposals.length);
    const hookById = new Map<string, string>();
    const candidates = await readProposalCandidates(admin, envelope.proposals.map(p => p.title));
    const hitsToRecord: { hitId: string; hook: string; backfillHook: boolean }[] = [];
    const missesToInsert: { index: number; hook: string; payload: ReturnType<typeof toSkeletonInsert> }[] = [];

    for (const [index, p] of envelope.proposals.entries()) {
      const hits = candidates[index];
      const skeleton = toSkeletonInsert(p, tier, serves);
      const hitId = firstCacheHitId(
        hits ?? null,
        contractFromRow(skeleton, brief),
      );
      if (hitId) {
        ids[index] = hitId;
        hookById.set(hitId, p.hook);
        hitsToRecord.push({
          hitId,
          hook: p.hook,
          backfillHook: !hits.find(hit => hit.id === hitId)?.hook,
        });
      } else {
        missesToInsert.push({ index, hook: p.hook, payload: skeleton });
      }
    }

    // Batch all new skeletons into one INSERT (Postgres preserves VALUES order
    // in RETURNING) and run any cache-hit bookkeeping concurrently.
    const [insertResult] = await Promise.all([
      missesToInsert.length > 0
        ? admin.from("recipes").insert(missesToInsert.map((m) => m.payload)).select("id")
        : Promise.resolve({ data: [] as { id: string }[], error: null }),
      ...hitsToRecord.map(async ({ hitId, hook, backfillHook }) => {
        await admin.rpc("increment_use_count", { recipe_id: hitId });
        if (backfillHook) {
          const { error: hookError } = await admin
            .from("recipes")
            .update({ hook })
            .eq("id", hitId)
            .is("hook", null);
          if (hookError) {
            logFailure("generate-proposals", "hook_backfill", hookError);
          }
        }
      }),
    ]);

    if (insertResult.error) throw insertResult.error;
    const insertedRows = (insertResult.data ?? []) as { id: string }[];
    for (const row of insertedRows) skeletonIds.push(row.id);
    if (insertedRows.length !== missesToInsert.length) {
      throw new Error("Could not insert all dinner cards");
    }
    for (let i = 0; i < missesToInsert.length; i++) {
      const miss = missesToInsert[i];
      const insertedId = insertedRows[i].id;
      ids[miss.index] = insertedId;
      hookById.set(insertedId, miss.hook);
    }

    // The association and brief stay private to this user's session. A shared
    // cache row never receives their context or allergy/preferences snapshot.
    const associationRows = ids.map((id, index) => ({
      session_id: sessionId, slot_index: index, recipe_id: id, status: "ready",
      prompt_meta: { version: 1, originalRecipeId: id, brief, contract: contractFromRow(toSkeletonInsert(envelope!.proposals[index], tier, serves), brief) },
    }));
    // Set before dispatch: an error/exception cannot prove the insert failed
    // to commit. After this boundary preserve cards and session state.
    publicationAttempted = true;
    const { error: itemError } = await admin.from("generation_items").insert(associationRows);
    if (itemError) throw itemError;

    const { data: rows, error: rowsError } = await admin.from("recipes").select("*").in(
      "id",
      ids,
    );
    const byId = new Map(
      (rows ?? []).map((r: Record<string, unknown>) => [r.id, r]),
    );
    if (rowsError || ids.some(id => !byId.has(id))) throw new Error("Could not read all dinner cards");
    const proposals = ids
      .map((id) => byId.get(id))
      .filter((r): r is Record<string, unknown> => Boolean(r))
      .map((row) => ({
        ...dbRowToClientRecipe(row, []),
        generationSessionId: sessionId,
        hook: (row.hook as string | null | undefined) ??
          hookById.get(String(row.id)),
      }));

    const { error: readyError } = await admin.from("generation_sessions").update({ status: "ready" }).eq(
      "id",
      sessionId,
    );
    if (readyError) throw new Error("Could not finish dinner session");
    return new Response(JSON.stringify({ proposals }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    if (publicationAttempted) {
      logFailure("generate-proposals", "publication_uncertain", err, { count: skeletonIds.length });
    } else {
      await failProposalSession(admin, sessionId, skeletonIds);
    }
    logFailure("generate-proposals", "generation", err);
    return errorResponse(
      ERRORS.GENERATION_FAILED,
      "The kitchen is busy — try again in a minute.",
      500,
    );
  }
}

Deno.serve((req) => handleProposals(req));
