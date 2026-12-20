import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { COLORS } from '../theme';

type ReportCategory = 'HARASSMENT' | 'CHEATING' | 'SPAM' | 'GRIEFING' | 'OTHER';

interface ReportModalProps {
  visible: boolean;
  targetName: string;
  onClose: () => void;
  onBlock: () => void;
  onReport: (category: ReportCategory) => void;
}

const CATEGORIES: ReportCategory[] = [
  'HARASSMENT',
  'CHEATING',
  'SPAM',
  'GRIEFING',
  'OTHER',
];

export function ReportModal({
  visible,
  targetName,
  onClose,
  onBlock,
  onReport,
}: ReportModalProps) {
  const [category, setCategory] = useState<ReportCategory>('HARASSMENT');

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.kicker}>TRUST & SAFETY</Text>
          <Text style={styles.title}>Manage {targetName}</Text>

          <Text style={styles.label}>Report Category</Text>
          <View style={styles.chips}>
            {CATEGORIES.map((c) => (
              <Pressable
                key={c}
                style={[styles.chip, category === c && styles.chipActive]}
                onPress={() => setCategory(c)}
              >
                <Text style={[styles.chipText, category === c && { color: COLORS.crimson }]}>
                  {c}
                </Text>
              </Pressable>
            ))}
          </View>

          <Pressable
            style={styles.reportBtn}
            onPress={() => {
              onReport(category);
              onClose();
            }}
          >
            <Text style={styles.reportBtnText}>Submit Report</Text>
          </Pressable>

          <Pressable
            style={styles.blockBtn}
            onPress={() => {
              onBlock();
              onClose();
            }}
          >
            <Text style={styles.blockBtnText}>Block Player (Mute Locally)</Text>
          </Pressable>

          <Pressable style={styles.cancelBtn} onPress={onClose}>
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(3,6,14,0.84)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  sheet: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    borderRadius: 16,
    padding: 18,
    gap: 10,
  },
  kicker: { color: COLORS.crimson, fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 18, fontWeight: '900' },
  label: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipActive: { borderColor: COLORS.crimson, backgroundColor: COLORS.crimsonBg },
  chipText: { color: COLORS.textMuted, fontSize: 10, fontWeight: '800' },
  reportBtn: {
    backgroundColor: COLORS.crimson,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
  },
  reportBtnText: { color: '#FFF', fontWeight: '900', fontSize: 13 },
  blockBtn: {
    borderWidth: 1,
    borderColor: COLORS.amber,
    backgroundColor: COLORS.amberBg,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  blockBtnText: { color: COLORS.amber, fontWeight: '800', fontSize: 12 },
  cancelBtn: { alignItems: 'center', paddingVertical: 6 },
  cancelText: { color: COLORS.textMuted, fontWeight: '700', fontSize: 12 },
});
