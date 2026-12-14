import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { Text, type TextTone } from '@/components/text';
import { type DashboardStatsModel, netWording, pendingWording } from '@/features/dashboard/model';
import { useMoney } from '@/features/money';
import { radii, spacing, useIsWide, useTheme } from '@/theme';

interface Tile {
  id: string;
  label: string;
  value: string;
  tone: TextTone;
  caption: string;
  /** Full sentence for screen readers. */
  spoken: string;
}

/** Your totals: owed to you, you owe, net and pending shares, each said in words. */
export function StatTiles({ stats }: { stats: DashboardStatsModel }) {
  const { format } = useMoney();
  const wide = useIsWide();
  const net = netWording(stats.net, format);
  const pending = pendingWording(stats.pendingShares);

  const tiles: Tile[] = [
    {
      id: 'owed',
      label: "You're owed",
      value: format(stats.owedToYou),
      tone: stats.owedToYou > 0 ? 'positive' : 'primary',
      caption: 'Across all groups',
      spoken: `You're owed ${format(stats.owedToYou)} across all groups.`,
    },
    {
      id: 'owe',
      label: 'You owe',
      value: format(stats.youOwe),
      tone: stats.youOwe > 0 ? 'negative' : 'primary',
      caption: 'Across all groups',
      spoken: `You owe ${format(stats.youOwe)} across all groups.`,
    },
    {
      id: 'net',
      label: 'Net balance',
      value: format(stats.net, { signDisplay: 'exceptZero' }),
      tone: net.tone === 'secondary' ? 'primary' : net.tone,
      caption: net.text,
      spoken: `Net balance: ${net.text}.`,
    },
    {
      id: 'pending',
      label: 'Pending',
      value: String(stats.pendingShares),
      tone: 'primary',
      caption: `${stats.pendingShares === 1 ? 'Share' : 'Shares'} of your expenses others owe`,
      spoken: `Pending: ${pending} of your expenses others owe.`,
    },
  ];

  return (
    <View style={styles.grid} testID="home-stats">
      {tiles.map((tile) => (
        <StatTile key={tile.id} tile={tile} wide={wide} />
      ))}
    </View>
  );
}

function StatTile({ tile, wide }: { tile: Tile; wide: boolean }) {
  const { colors } = useTheme();
  // The tiles get wider with the text size, so amounts never break; past a point, one per row.
  const { fontScale } = useWindowDimensions();
  const basis = (wide ? 180 : 150) * Math.max(1, fontScale);
  return (
    <View
      style={[styles.tile, { flexBasis: basis, backgroundColor: colors.card }]}
      accessible
      accessibilityLabel={tile.spoken}
      testID={`home-stat-${tile.id}`}
    >
      <Text variant="footnote" tone="secondary">
        {tile.label}
      </Text>
      <Text variant="title2" tone={tile.tone} style={styles.value}>
        {tile.value}
      </Text>
      <Text variant="footnote" tone="secondary">
        {tile.caption}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  // Two per row on phones, four on wide windows; one per row when the text is very large.
  tile: {
    flexGrow: 1,
    // Never wider than the row, whatever the basis.
    flexShrink: 1,
    borderRadius: radii.card,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: 2,
  },
  value: { fontVariant: ['tabular-nums'] },
});
