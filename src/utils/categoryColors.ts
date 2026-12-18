import type { FoodCategory } from '../types.ts';

export interface CategoryColorTheme {
  text: string;
  surface: string;
  border: string;
  chartHex: string;
}

export const CATEGORY_COLOR_MAP: Record<FoodCategory, CategoryColorTheme> = {
  'Dairy & Milk Products': {
    text: 'text-sky-800',
    surface: 'bg-sky-50',
    border: 'border-sky-200',
    chartHex: '#0ea5e9'
  },
  'Biscuits & Chocolates': {
    text: 'text-amber-800',
    surface: 'bg-amber-50',
    border: 'border-amber-200',
    chartHex: '#f59e0b'
  },
  'Rice, Flour & Pulses': {
    text: 'text-yellow-800',
    surface: 'bg-yellow-50',
    border: 'border-yellow-200',
    chartHex: '#eab308'
  },
  'Edible Oils & Ghee': {
    text: 'text-orange-800',
    surface: 'bg-orange-50',
    border: 'border-orange-200',
    chartHex: '#f97316'
  },
  'Beverages & Juices': {
    text: 'text-teal-800',
    surface: 'bg-teal-50',
    border: 'border-teal-200',
    chartHex: '#14b8a6'
  },
  'Noodles & Pasta': {
    text: 'text-emerald-800',
    surface: 'bg-emerald-50',
    border: 'border-emerald-200',
    chartHex: '#10b981'
  },
  'Spices & Masala': {
    text: 'text-rose-800',
    surface: 'bg-rose-50',
    border: 'border-rose-200',
    chartHex: '#f43f5e'
  },
  'Canned & Jarred Foods': {
    text: 'text-indigo-800',
    surface: 'bg-indigo-50',
    border: 'border-indigo-200',
    chartHex: '#6366f1'
  },
  'Packaged Snacks': {
    text: 'text-fuchsia-800',
    surface: 'bg-fuchsia-50',
    border: 'border-fuchsia-200',
    chartHex: '#d946ef'
  },
  'Bakery (Packaged)': {
    text: 'text-amber-900',
    surface: 'bg-amber-50',
    border: 'border-amber-200',
    chartHex: '#d97706'
  },
  'Frozen Packaged': {
    text: 'text-cyan-800',
    surface: 'bg-cyan-50',
    border: 'border-cyan-200',
    chartHex: '#06b6d4'
  },
  'Condiments & Sauces': {
    text: 'text-violet-800',
    surface: 'bg-violet-50',
    border: 'border-violet-200',
    chartHex: '#8b5cf6'
  },
  'Other Packaged': {
    text: 'text-slate-700',
    surface: 'bg-slate-100',
    border: 'border-slate-200',
    chartHex: '#64748b'
  },
  // Legacy alias colors
  Dairy: {
    text: 'text-sky-800',
    surface: 'bg-sky-50',
    border: 'border-sky-200',
    chartHex: '#0ea5e9'
  },
  Bakery: {
    text: 'text-amber-800',
    surface: 'bg-amber-50',
    border: 'border-amber-200',
    chartHex: '#f59e0b'
  },
  'Grains & Pulses': {
    text: 'text-yellow-800',
    surface: 'bg-yellow-50',
    border: 'border-yellow-200',
    chartHex: '#eab308'
  },
  Frozen: {
    text: 'text-cyan-800',
    surface: 'bg-cyan-50',
    border: 'border-cyan-200',
    chartHex: '#06b6d4'
  },
  Canned: {
    text: 'text-indigo-800',
    surface: 'bg-indigo-50',
    border: 'border-indigo-200',
    chartHex: '#6366f1'
  },
  Snacks: {
    text: 'text-fuchsia-800',
    surface: 'bg-fuchsia-50',
    border: 'border-fuchsia-200',
    chartHex: '#d946ef'
  },
  Beverages: {
    text: 'text-teal-800',
    surface: 'bg-teal-50',
    border: 'border-teal-200',
    chartHex: '#14b8a6'
  },
  'Spices & Condiments': {
    text: 'text-violet-800',
    surface: 'bg-violet-50',
    border: 'border-violet-200',
    chartHex: '#8b5cf6'
  },
  Other: {
    text: 'text-slate-700',
    surface: 'bg-slate-100',
    border: 'border-slate-200',
    chartHex: '#64748b'
  }
};

export function getCategoryColor(category: FoodCategory | string): CategoryColorTheme {
  return CATEGORY_COLOR_MAP[category as FoodCategory] || CATEGORY_COLOR_MAP['Other Packaged'];
}
