import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { BodyText } from '../../components/Text';
import { SquareCheckbox } from '../../components/SquareCheckbox';
import { palette } from '../../design';

const CHECKBOX = 22;
const CHECKBOX_GAP = 14;

/**
 * Mise-en-place checklist row (Recipe Detail + Cooking Mode). Name and
 * quantity share the top line; the prep note runs full width underneath,
 * aligned under the name, so a long quantity can never squeeze it into a
 * skinny column (two-column open portrait, narrow phones).
 */
export function IngredientRow({
  id,
  name,
  quantity,
  notes,
  checked,
  onToggle,
  half = false,
}: {
  id: string;
  name: string;
  quantity?: string;
  notes?: string;
  checked: boolean;
  onToggle: (id: string) => void;
  half?: boolean;
}) {
  const note = notes?.trim();
  return (
    <Pressable
      onPress={() => onToggle(id)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={[quantity, name, note].filter(Boolean).join(', ')}
      style={[styles.row, half ? styles.half : null]}
    >
      {({ pressed }) => (
        <View style={[styles.inner, pressed ? styles.pressed : null]}>
          <View style={styles.top}>
            <SquareCheckbox checked={checked} size={CHECKBOX} />
            <BodyText
              size={16}
              weight="semi"
              color={checked ? palette.textTertiary : palette.ink}
              style={[styles.name, checked ? styles.struck : null]}
            >
              {name}
            </BodyText>
            {quantity ? (
              <BodyText
                size={13}
                weight="medium"
                color={checked ? palette.textTertiary : palette.textSecondary}
                style={[styles.qty, checked ? styles.struck : null]}
              >
                {quantity}
              </BodyText>
            ) : null}
          </View>
          {note ? (
            <BodyText
              size={13}
              color={checked ? palette.textTertiary : palette.textSecondary}
              style={styles.note}
            >
              {note}
            </BodyText>
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Square outer row carries the divider; the rounded inner fill takes the
  // press tint, so the hairline never curves up at the corners.
  row: {
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.ingredientRowBorder,
  },
  inner: {
    paddingVertical: 8,
    paddingHorizontal: 8,
    marginHorizontal: -4,
    borderRadius: 10,
  },
  half: {
    width: '48%',
  },
  pressed: {
    backgroundColor: palette.well,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: CHECKBOX_GAP,
  },
  name: {
    flex: 1,
    letterSpacing: -0.15,
    lineHeight: 22,
  },
  // Long descriptive quantities ("2 fillets (about 6 oz each)") wrap
  // right-aligned within their cap instead of crushing the name.
  qty: {
    flexShrink: 1,
    maxWidth: '46%',
    textAlign: 'right',
    lineHeight: 22,
  },
  struck: {
    textDecorationLine: 'line-through',
  },
  note: {
    marginTop: 2,
    marginLeft: CHECKBOX + CHECKBOX_GAP,
  },
});
