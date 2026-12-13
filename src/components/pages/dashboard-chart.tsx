import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

export interface DashboardSeries {
  weeklySpending: { name: string; amount: number }[]
  categorySpending: { name: string; value: number }[]
  monthlyOverview: { name: string; total: number; settled: number }[]
}

export type DashboardChartProps =
  | { kind: "weekly"; data: DashboardSeries["weeklySpending"] }
  | { kind: "monthly"; data: DashboardSeries["monthlyOverview"] }
  | {
      kind: "category"
      data: DashboardSeries["categorySpending"]
      color: (index: number) => string
      formatAmount: (amount: number) => string
    }

const tooltipStyle = {
  backgroundColor: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: "12px",
  color: "var(--popover-foreground)",
  fontSize: 12,
}

const axisStyle = { stroke: "var(--muted-foreground)", fontSize: 11 }

function plot(props: DashboardChartProps) {
  switch (props.kind) {
    case "weekly":
      return (
        <AreaChart data={props.data}>
          <defs>
            <linearGradient id="colorAmount" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#6366F1" stopOpacity={0.4} />
              <stop offset="95%" stopColor="#6366F1" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="name" {...axisStyle} />
          <YAxis {...axisStyle} />
          <Tooltip contentStyle={tooltipStyle} />
          <Area type="monotone" dataKey="amount" stroke="#6366F1" strokeWidth={2} fill="url(#colorAmount)" />
        </AreaChart>
      )
    case "category":
      return (
        <PieChart>
          <Pie data={props.data} cx="50%" cy="50%" innerRadius={55} outerRadius={85} paddingAngle={4} dataKey="value">
            {props.data.map((item, index) => (
              <Cell key={item.name} fill={props.color(index)} />
            ))}
          </Pie>
          <Tooltip contentStyle={tooltipStyle} formatter={(value) => typeof value === "number" ? props.formatAmount(value) : undefined} />
        </PieChart>
      )
    case "monthly":
      return (
        <BarChart data={props.data} barGap={4}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="name" {...axisStyle} />
          <YAxis {...axisStyle} />
          <Tooltip contentStyle={tooltipStyle} />
          <Bar dataKey="total" fill="#6366F1" radius={[4, 4, 0, 0]} />
          <Bar dataKey="settled" fill="#818CF8" radius={[4, 4, 0, 0]} />
        </BarChart>
      )
  }
}

export default function DashboardChart(props: DashboardChartProps) {
  return <ResponsiveContainer width="100%" height="100%">{plot(props)}</ResponsiveContainer>
}
