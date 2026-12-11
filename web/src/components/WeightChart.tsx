'use client';
import { useTheme } from '@mui/material';
import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

/**
 * График веса с коридором нормы породы (p3–p97 и p25–p75) по возрасту в месяцах (ТЗ §2.4.3, A-41).
 * Точки взвешиваний накладываются на нормативные кривые.
 */
export function WeightChart({ data }: { data: { logs: any[]; norm: any[] } }) {
  const t = useTheme();
  const maxAge = Math.max(...data.logs.map((l) => l.ageMonths), 3);
  const rows = data.norm.filter((n) => n.ageMonths <= maxAge + 2).map((n) => ({
    age: n.ageMonths, outer: [round(n.p3), round(n.p97)], inner: [round(n.p25), round(n.p75)], p50: round(n.p50),
    weight: data.logs.filter((l) => l.ageMonths === n.ageMonths).at(-1)?.weightKg ?? null,
  }));
  return (
    <ResponsiveContainer width="100%" height={320}>
      <ComposedChart data={rows} margin={{ top: 10, right: 16, bottom: 0, left: -10 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={t.palette.divider} />
        <XAxis dataKey="age" tickFormatter={(v) => `${v} м`} stroke={t.palette.text.secondary} />
        <YAxis unit=" кг" stroke={t.palette.text.secondary} />
        <Tooltip formatter={(v: any, n: any) => [Array.isArray(v) ? `${v[0]}–${v[1]} кг` : `${v} кг`, n]} labelFormatter={(l) => `Возраст ${l} мес`} />
        <Legend />
        <Area dataKey="outer" name="Широкая норма (p3–p97)" stroke="none" fill={t.palette.secondary.main} fillOpacity={0.12} />
        <Area dataKey="inner" name="Норма (p25–p75)" stroke="none" fill={t.palette.secondary.main} fillOpacity={0.25} />
        <Line dataKey="p50" name="Медиана породы" stroke={t.palette.secondary.main} strokeDasharray="5 4" dot={false} />
        <Line dataKey="weight" name="Вес питомца" stroke={t.palette.primary.main} strokeWidth={3} connectNulls dot={{ r: 5 }} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
const round = (v: number) => Math.round(v * 10) / 10;
