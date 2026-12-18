import { FoodCategory, StorageLocation, FoodItem } from '../types';
import { SHELF_LIFE_ESTIMATES } from '../data/mockData';
import { calculateDaysRemaining } from './expiryCalculator';

export type VoiceLanguage = 'en-IN' | 'kn-IN' | 'hi-IN';

export interface ParsedVoiceCommand {
  type:
    | 'ADD_ITEM'
    | 'CHECK_EXPIRY'
    | 'CHECK_ITEM'
    | 'USE_ITEM'
    | 'ADD_SHOPPING'
    | 'UNKNOWN';
  rawTranscript: string;
  responseSpeech: string;
  itemData?: {
    name: string;
    category: FoodCategory;
    quantity: number;
    unit: string;
    storageLocation: StorageLocation;
    expiryDate: string;
    price: number;
    brand?: string;
  };
  targetItemName?: string;
  targetQuantity?: number;
}

const MULTILINGUAL_FOOD_MAP: Array<{ terms: string[]; canonical: string; category: FoodCategory }> = [
  {
    terms: ['milk', 'milk packet', 'ಹಾಲು', 'haalu', 'halu', 'दूध', 'doodh', 'dudh'],
    canonical: 'Milk Packet',
    category: 'Dairy & Milk Products'
  },
  {
    terms: ['curd', 'yogurt', 'yoghurt', 'ಮೊಸರು', 'mosaru', 'ದಹಿ', 'दही', 'dahi'],
    canonical: 'Curd Packet',
    category: 'Dairy & Milk Products'
  },
  {
    terms: ['butter', 'ಬೆಣ್ಣೆ', 'benne', 'मक्खन', 'makkhan'],
    canonical: 'Packaged Butter',
    category: 'Dairy & Milk Products'
  },
  {
    terms: ['ghee', 'ತುಪ್ಪ', 'tuppa', 'घी', 'ghee'],
    canonical: 'Packaged Ghee',
    category: 'Edible Oils & Ghee'
  },
  {
    terms: ['paneer', 'ಪನೀರ್', 'ಪನ್ನೀರ್', 'पनीर'],
    canonical: 'Packaged Paneer',
    category: 'Dairy & Milk Products'
  },
  {
    terms: ['cheese', 'ಚೀಸ್', 'चीज', 'चीज़'],
    canonical: 'Cheese Slices',
    category: 'Dairy & Milk Products'
  },
  {
    terms: ['biscuit', 'biscuits', 'cookies', 'ಬಿಸ್ಕೆಟ್', 'ಬಿಸ್ಕತ್ತು', 'बिस्कुट'],
    canonical: 'Biscuit Packet',
    category: 'Biscuits & Chocolates'
  },
  {
    terms: ['chocolate', 'chocolates', 'ಚಾಕೊಲೇಟ್', 'चॉकलेट'],
    canonical: 'Chocolate Bar',
    category: 'Biscuits & Chocolates'
  },
  {
    terms: ['bread', 'loaf', 'ಬ್ರೆಡ್', 'ब्रेड'],
    canonical: 'Packaged Bread',
    category: 'Bakery (Packaged)'
  },
  {
    terms: ['bun', 'buns', 'ಬನ್', 'बन'],
    canonical: 'Packaged Buns',
    category: 'Bakery (Packaged)'
  },
  {
    terms: ['rice', 'basmati', 'ಅಕ್ಕಿ', 'akki', 'चावल', 'chawal'],
    canonical: 'Basmati Rice Bag',
    category: 'Rice, Flour & Pulses'
  },
  {
    terms: ['dal', 'daal', 'lentil', 'lentils', 'ಬೇಳೆ', 'ತೊಗರಿ ಬೇಳೆ', 'bele', 'दाल'],
    canonical: 'Dal Packet',
    category: 'Rice, Flour & Pulses'
  },
  {
    terms: ['wheat', 'flour', 'atta', 'ಗೋಧಿ ಹಿಟ್ಟು', 'ಹಿಟ್ಟು', 'आटा', 'गेहूं', 'aata'],
    canonical: 'Atta Flour Packet',
    category: 'Rice, Flour & Pulses'
  },
  {
    terms: ['rava', 'semolina', 'suji', 'ರವೆ', 'सूजी', 'रवा'],
    canonical: 'Rava Packet',
    category: 'Rice, Flour & Pulses'
  },
  {
    terms: ['oats', 'ಓಟ್ಸ್', 'ओट्स'],
    canonical: 'Packaged Oats',
    category: 'Rice, Flour & Pulses'
  },
  {
    terms: ['pasta', 'ಪಾಸ್ತಾ', 'पास्ता'],
    canonical: 'Packaged Pasta',
    category: 'Noodles & Pasta'
  },
  {
    terms: ['noodles', 'maggi', 'ನೂಡಲ್ಸ್', 'नूडल्स'],
    canonical: 'Instant Noodles Packet',
    category: 'Noodles & Pasta'
  },
  {
    terms: ['oil', 'sunflower oil', 'cooking oil', 'ಎಣ್ಣೆ', 'enne', 'तेल', 'tel'],
    canonical: 'Cooking Oil Bottle',
    category: 'Edible Oils & Ghee'
  },
  {
    terms: ['juice', 'tetrapak', 'ಜ್ಯೂಸ್', 'ರಸ', 'जूस'],
    canonical: 'Packaged Juice Carton',
    category: 'Beverages & Juices'
  },
  {
    terms: ['soda', 'soft drink', 'cola', 'ಕೋಲ್ಡ್ ಡ್ರಿಂಕ್', 'सोडा'],
    canonical: 'Soft Drink Bottle',
    category: 'Beverages & Juices'
  },
  {
    terms: ['tea', 'ಚಹಾ', 'ಟೀ', 'चाय', 'chai'],
    canonical: 'Packaged Tea Powder',
    category: 'Beverages & Juices'
  },
  {
    terms: ['coffee', 'ಕಾಫಿ', 'कॉफी', 'कॉफ़ी'],
    canonical: 'Packaged Coffee Jar',
    category: 'Beverages & Juices'
  },
  {
    terms: ['sugar', 'ಸಕ್ಕರೆ', 'sakkare', 'चीनी', 'शक्कर', 'cheeni'],
    canonical: 'Packaged Sugar',
    category: 'Other Packaged'
  },
  {
    terms: ['salt', 'ಉಪ್ಪು', 'uppu', 'नमक', 'namak'],
    canonical: 'Packaged Salt',
    category: 'Spices & Masala'
  },
  {
    terms: ['turmeric', 'ಅರಿಶಿನ', 'हल्दी'],
    canonical: 'Turmeric Powder Packet',
    category: 'Spices & Masala'
  },
  {
    terms: ['masala', 'spice', 'ಮಸಾಲೆ', 'मसाला'],
    canonical: 'Masala Spice Packet',
    category: 'Spices & Masala'
  },
  {
    terms: ['sauce', 'ketchup', 'ಸಾಸ್', 'ಕೆಚಪ್', 'सॉस', 'केचप'],
    canonical: 'Ketchup Bottle',
    category: 'Condiments & Sauces'
  },
  {
    terms: ['canned', 'can', 'ಕ್ಯಾನ್', 'कैन'],
    canonical: 'Canned Food Tin',
    category: 'Canned & Jarred Foods'
  },
  {
    terms: ['frozen', 'ice cream', 'ಐಸ್ ಕ್ರೀಮ್', 'आइसक्रीम'],
    canonical: 'Frozen Packaged Box',
    category: 'Frozen Packaged'
  },
  {
    terms: ['chips', 'namkeen', 'snack', 'ಚಿಪ್ಸ್', 'चिप्स'],
    canonical: 'Packaged Chips',
    category: 'Packaged Snacks'
  }
];

const CATEGORY_KEYWORDS: Record<FoodCategory, string[]> = {
  'Dairy & Milk Products': ['milk', 'cheese', 'yogurt', 'curd', 'butter', 'paneer', 'cream', 'ಹಾಲು', 'ಮೊಸರು', 'ಬೆಣ್ಣೆ', 'ಪನೀರ್', 'दूध', 'दही', 'मक्खन', 'पनीर'],
  'Biscuits & Chocolates': ['biscuit', 'biscuits', 'chocolate', 'chocolates', 'cookies', 'ಬಿಸ್ಕೆಟ್', 'ಚಾಕೊಲೇಟ್', 'बिस्कुट', 'चॉकलेट'],
  'Rice, Flour & Pulses': ['rice', 'basmati', 'dal', 'daal', 'lentil', 'wheat', 'flour', 'atta', 'oats', 'rava', 'suji', 'ಅಕ್ಕಿ', 'ಬೇಳೆ', 'ಹಿಟ್ಟು', 'ರವೆ', 'चावल', 'दाल', 'आटा', 'सूजी'],
  'Edible Oils & Ghee': ['oil', 'ghee', 'ತುಪ್ಪ', 'ಎಣ್ಣೆ', 'तेल', 'घी'],
  'Beverages & Juices': ['juice', 'tea', 'coffee', 'soda', 'cola', 'drink', 'ಜ್ಯೂಸ್', 'ಚಹಾ', 'ಕಾಫಿ', 'जूस', 'चाय', 'कॉफी'],
  'Noodles & Pasta': ['pasta', 'noodles', 'maggi', 'macaroni', 'ಪಾಸ್ತಾ', 'ನೂಡಲ್ಸ್', 'पास्ता', 'नूडल्स'],
  'Spices & Masala': ['salt', 'pepper', 'turmeric', 'masala', 'spice', 'ಉಪ್ಪು', 'ಮಸಾಲೆ', 'ನमक', 'हल्दी', 'मसाला'],
  'Canned & Jarred Foods': ['can', 'canned', 'jar', 'jam', 'pickle', 'ಕ್ಯಾನ್', 'कैन'],
  'Packaged Snacks': ['chips', 'namkeen', 'popcorn', 'snacks', 'ಚಿಪ್ಸ್', 'चिप्स', 'नमकीन'],
  'Bakery (Packaged)': ['bread', 'loaf', 'buns', 'bun', 'cake', 'rusk', 'ಬ್ರೆಡ್', 'ಬನ್', 'ಕೇಕ್', 'ब्रेड', 'बन', 'केक'],
  'Frozen Packaged': ['frozen', 'ice cream', 'nuggets', 'ಐಸ್ ಕ್ರೀಮ್', 'ಫ್ರೀಜರ್', 'आइसक्रीम'],
  'Condiments & Sauces': ['ketchup', 'sauce', 'mayo', 'vinegar', 'ಸಾಸ್', 'ಕೆಚಪ್', 'सॉस', 'केचप'],
  'Other Packaged': ['sugar', 'ಸಕ್ಕರೆ', 'चीनी'],
  Dairy: [],
  Bakery: [],
  'Grains & Pulses': [],
  Frozen: [],
  Canned: [],
  Snacks: [],
  Beverages: [],
  'Spices & Condiments': [],
  Other: []
};

const STORAGE_KEYWORDS: Record<StorageLocation, string[]> = {
  'Warehouse / Dry Storage': ['warehouse', 'storeroom', 'godown', 'dry storage', 'ಗೋದಾಮು', 'गोदाम'],
  'Display Shelf / Counter': ['display', 'shelf', 'counter', 'rack', 'ಕೌಂಟರ್', 'ಶೆಲ್ಫ್', 'काउंटर', 'शेल्फ'],
  Refrigerator: ['fridge', 'refrigerator', 'chiller', 'cold', 'ಫ್ರಿಡ್ಜ್', 'ಫ್ರಿಜ್', 'फ्रिज', 'फ्रीज'],
  Freezer: ['freezer', 'freeze', 'deep freezer', 'ಫ್ರೀಜರ್', 'फ्रीजर', 'डीप फ्रीजर'],
  'Cupboard / Pantry': ['cupboard', 'pantry', 'cabinet', 'closet', 'ಕಪಾಟು', 'ಪ್ಯಾಂಟ್ರಿ', 'अलमारी', 'पैंट्री'],
  Countertop: ['countertop', 'table']
};

const UNIT_PATTERNS: Array<{ pattern: RegExp; unit: string }> = [
  { pattern: /(?:^|[\s\d])(?:packets?|pkts?|packs?|packet|ಪ್ಯಾಕೆಟ್‌?(?:ಗಳು)?|ಪ್ಯಾಕ್|पैकेट|पैक)(?=$|[\s,.!?])/i, unit: 'Packets' },
  { pattern: /(?:^|[\s\d])(?:boxes?|box|ಬಾಕ್ಸ್|बॉक्स|डिब्बा)(?=$|[\s,.!?])/i, unit: 'Boxes' },
  { pattern: /(?:^|[\s\d])(?:cartons?|carton|ಕಾರ್ಟನ್|कार्टन)(?=$|[\s,.!?])/i, unit: 'Cartons' },
  { pattern: /(?:^|[\s\d])(?:bags?|bag|ಚೀಲ|ಬ್ಯಾಗ್|बैग|बोरी)(?=$|[\s,.!?])/i, unit: 'Bags' },
  { pattern: /(?:^|[\s\d])(?:bottles?|ಬಾಟಲ್|ಬಾಟಲಿ|बोतल)(?=$|[\s,.!?])/i, unit: 'Bottles' },
  { pattern: /(?:^|[\s\d])(?:cans?|ಕ್ಯಾನ್|कैन)(?=$|[\s,.!?])/i, unit: 'Cans' },
  { pattern: /(?:^|[\s\d])(?:jars?|jar|ಜಾರ್|जार)(?=$|[\s,.!?])/i, unit: 'Jars' },
  { pattern: /(?:^|[\s\d])(?:kgs?|kilograms?|kilo|ಕೆಜಿ|ಕಿಲೋ(?:ಗ್ರಾಂ)?|किलो(?:ग्राम)?|केजी)(?=$|[\s,.!?])/i, unit: 'kg' },
  { pattern: /(?:^|[\s\d])(?:grams?|gms?|g|ಗ್ರಾಂ|ग्राम)(?=$|[\s,.!?])/i, unit: 'g' },
  { pattern: /(?:^|[\s\d])(?:litres?|liters?|ltrs?|l|ಲೀಟರ್|लीटर)(?=$|[\s,.!?])/i, unit: 'Litres' },
  { pattern: /(?:^|[\s\d])(?:ml|millilitres?|milliliters?|ಮಿಲಿ|मिली)(?=$|[\s,.!?])/i, unit: 'ml' },
  { pattern: /(?:^|[\s\d])(?:pieces?|pcs|piece|ತುಂಡು(?:ಗಳು)?|ಪೀಸ್|ನಂ|पीस|नग)(?=$|[\s,.!?])/i, unit: 'Pieces' }
];

const STORAGE_LABELS: Record<VoiceLanguage, Record<StorageLocation, string>> = {
  'en-IN': {
    'Warehouse / Dry Storage': 'Warehouse / Dry Storage',
    'Display Shelf / Counter': 'Display Shelf / Counter',
    Refrigerator: 'Refrigerator',
    Freezer: 'Freezer',
    'Cupboard / Pantry': 'Cupboard / Pantry',
    Countertop: 'Countertop'
  },
  'kn-IN': {
    'Warehouse / Dry Storage': 'ಗೋದಾಮು',
    'Display Shelf / Counter': 'ಡಿಸ್‌ಪ್ಲೇ ಶೆಲ್ಫ್',
    Refrigerator: 'ಫ್ರಿಡ್ಜ್',
    Freezer: 'ಫ್ರೀಜರ್',
    'Cupboard / Pantry': 'ಕಪಾಟು',
    Countertop: 'ಕೌಂಟರ್'
  },
  'hi-IN': {
    'Warehouse / Dry Storage': 'गोदाम',
    'Display Shelf / Counter': 'डिस्प्ले शेल्फ',
    Refrigerator: 'फ्रिज',
    Freezer: 'फ्रीजर',
    'Cupboard / Pantry': 'अलमारी',
    Countertop: 'काउंटर'
  }
};

function normalizeDigitsAndNumbers(input: string): string {
  let out = input
    .replace(/[೦-೯]/g, d => String(d.charCodeAt(0) - 0x0ce6))
    .replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x0966));

  const numberWords: Array<[RegExp, string]> = [
    [/(?:^|\s)(?:one|ಒಂದು|एक)(?=\s|$)/gi, ' 1'],
    [/(?:^|\s)(?:two|ಎರಡು|दो)(?=\s|$)/gi, ' 2'],
    [/(?:^|\s)(?:three|ಮೂರು|तीन)(?=\s|$)/gi, ' 3'],
    [/(?:^|\s)(?:four|ನಾಲ್ಕು|चार)(?=\s|$)/gi, ' 4'],
    [/(?:^|\s)(?:five|ಐದು|पांच|पाँच)(?=\s|$)/gi, ' 5'],
    [/(?:^|\s)(?:six|ಆರು|छह)(?=\s|$)/gi, ' 6'],
    [/(?:^|\s)(?:ten|ಹತ್ತು|दस)(?=\s|$)/gi, ' 10'],
    [/(?:^|\s)(?:half|ಅರ್ಧ|आधा)(?=\s|$)/gi, ' 0.5']
  ];

  for (const [regex, replacement] of numberWords) {
    out = out.replace(regex, replacement);
  }

  return out.trim();
}

export function parseRelativeExpiry(text: string, baseDateStr: string): string {
  const base = new Date(baseDateStr);
  const lower = normalizeDigitsAndNumbers(text).toLowerCase();

  if (lower.includes('today') || lower.includes('ಇಂದು') || lower.includes('ಈ ದಿನ') || lower.includes('आज')) {
    return baseDateStr;
  }
  if (lower.includes('day after tomorrow') || lower.includes('ನಾಡಿದ್ದು') || lower.includes('परसों')) {
    base.setDate(base.getDate() + 2);
    return base.toISOString().split('T')[0];
  }
  if (lower.includes('tomorrow') || lower.includes('ನಾಳೆ') || lower.includes('कल')) {
    base.setDate(base.getDate() + 1);
    return base.toISOString().split('T')[0];
  }

  const daysMatch = lower.match(/(\d+)\s*(?:days?|ದಿನಗಳು|ದಿನದಲ್ಲಿ|ದಿನ|दिनों|दिन)/i);
  if (daysMatch && daysMatch[1]) {
    base.setDate(base.getDate() + parseInt(daysMatch[1], 10));
    return base.toISOString().split('T')[0];
  }

  if (
    lower.includes('in a week') ||
    lower.includes('in 1 week') ||
    lower.includes('one week') ||
    lower.includes('ಒಂದು ವಾರ') ||
    lower.includes('एक हफ्ते') ||
    lower.includes('एक सप्ताह')
  ) {
    base.setDate(base.getDate() + 7);
    return base.toISOString().split('T')[0];
  }

  const weeksMatch = lower.match(/(\d+)\s*(?:weeks?|ವಾರ|ಹಫ್ತೆ|हफ्ते|सप्ताह)/i);
  if (weeksMatch && weeksMatch[1]) {
    base.setDate(base.getDate() + parseInt(weeksMatch[1], 10) * 7);
    return base.toISOString().split('T')[0];
  }

  const monthsMatch = lower.match(/(\d+)\s*(?:months?|ತಿಂಗಳು|महीने|माह)/i);
  if (monthsMatch && monthsMatch[1]) {
    base.setDate(base.getDate() + parseInt(monthsMatch[1], 10) * 30);
    return base.toISOString().split('T')[0];
  }

  if (
    lower.includes('in a month') ||
    lower.includes('in 1 month') ||
    lower.includes('ಒಂದು ತಿಂಗಳು') ||
    lower.includes('एक महीने') ||
    lower.includes('एक माह')
  ) {
    base.setDate(base.getDate() + 30);
    return base.toISOString().split('T')[0];
  }

  base.setDate(base.getDate() + 30);
  return base.toISOString().split('T')[0];
}

function findMappedFood(lower: string): { canonical: string; category: FoodCategory } | null {
  for (const entry of MULTILINGUAL_FOOD_MAP) {
    if (entry.terms.some(term => lower.includes(term.toLowerCase()))) {
      return { canonical: entry.canonical, category: entry.category };
    }
  }
  return null;
}

export function parseVoiceCommand(
  rawTranscript: string,
  currentDate: string,
  existingFoodItems: FoodItem[] = [],
  language: VoiceLanguage = 'en-IN'
): ParsedVoiceCommand {
  const text = rawTranscript.trim();
  const normalized = normalizeDigitsAndNumbers(text);
  const lower = normalized.toLowerCase();

  // 1. QUERY: What is expiring soon?
  if (
    lower.includes('expiring soon') ||
    lower.includes('what is expiring') ||
    lower.includes('check expiry') ||
    lower.includes('near expiry') ||
    lower.includes('ಹಾಳಾಗುವ') ||
    lower.includes('ಮುಗಿಯುವ') ||
    lower.includes('ಎಕ್ಸ್‌ಪೈರ್') ||
    lower.includes('एक्सपायर')
  ) {
    const expiring = existingFoodItems.filter(item => {
      if (item.status !== 'active' || item.quantity <= 0) return false;
      const days = calculateDaysRemaining(item.expiryDate, currentDate);
      return days <= 15;
    });

    if (expiring.length === 0) {
      const responseSpeech =
        language === 'kn-IN'
          ? 'ನಿಮ್ಮ ವ್ಯಾಪಾರದ ಸ್ಟಾಕ್‌ನಲ್ಲಿ ಮುಂದಿನ 15 ದಿನಗಳಲ್ಲಿ ಯಾವ ಪ್ಯಾಕೇಜ್ ಮಾಡಿದ ಉತ್ಪನ್ನವೂ ಅವಧಿ ಮುಗಿಯುವುದಿಲ್ಲ.'
          : language === 'hi-IN'
          ? 'आपके बिज़नेस स्टॉक में अगले 15 दिनों में कोई भी पैकेज्ड उत्पाद एक्सपायर नहीं हो रहा है।'
          : 'All packaged products in your business inventory are safe for the next 15 days.';

      return {
        type: 'CHECK_EXPIRY',
        rawTranscript: text,
        responseSpeech
      };
    }

    const itemsSummary = expiring
      .slice(0, 4)
      .map(i => {
        const days = calculateDaysRemaining(i.expiryDate, currentDate);
        if (language === 'kn-IN') {
          return days < 0
            ? `${i.name} (ಅವಧಿ ಮುಗಿದಿದೆ)`
            : days === 0
            ? `${i.name} (ಇಂದೇ ಮುಗಿಯುತ್ತದೆ)`
            : days === 1
            ? `${i.name} (ನಾಳೆ ಮುಗಿಯುತ್ತದೆ)`
            : `${i.name} (${days} ದಿನಗಳು)`;
        }
        if (language === 'hi-IN') {
          return days < 0
            ? `${i.name} (एक्सपायर हो चुका)`
            : days === 0
            ? `${i.name} (आज एक्सपायर)`
            : days === 1
            ? `${i.name} (कल एक्सपायर)`
            : `${i.name} (${days} दिन बाकी)`;
        }
        return days < 0
          ? `${i.name} (expired)`
          : days === 0
          ? `${i.name} (expires today)`
          : days === 1
          ? `${i.name} (expires tomorrow)`
          : `${i.name} (${days} days left)`;
      })
      .join(', ');

    const responseSpeech =
      language === 'kn-IN'
        ? `ಶೀಘ್ರದಲ್ಲೇ ಅವಧಿ ಮುಗಿಯಲಿರುವ ${expiring.length} ಪ್ಯಾಕೇಜ್ ಉತ್ಪನ್ನಗಳಿವೆ: ${itemsSummary}.`
        : language === 'hi-IN'
        ? `आपके स्टॉक में ${expiring.length} पैकेज्ड आइटम जल्द एक्सपायर होने वाले हैं: ${itemsSummary}।`
        : `You have ${expiring.length} packaged batch(es) nearing expiry or expired: ${itemsSummary}.`;

    return {
      type: 'CHECK_EXPIRY',
      rawTranscript: text,
      responseSpeech
    };
  }

  // 2. QUERY: Do we have [item]?
  const enCheckMatch = lower.match(/(?:do we have|check stock for|check if we have|is there any|do i have)\s+(.+)/i);
  const knCheck =
    lower.includes('ಇದೆಯಾ') ||
    lower.includes('ಇದೆಯೇ') ||
    lower.includes('ಇದೆನಾ') ||
    lower.includes('ಹುಡುಕಿ');
  const hiCheck =
    lower.includes('क्या हमारे पास') ||
    lower.includes('है क्या') ||
    lower.includes('ढूंढो') ||
    lower.includes('खोजो') ||
    lower.includes('चेक करो');

  if ((enCheckMatch && enCheckMatch[1]) || knCheck || hiCheck) {
    let query = enCheckMatch?.[1]
      ? enCheckMatch[1].replace(/[?.!]/g, '').trim()
      : lower
          .replace(/(?:ಇದೆಯಾ|ಇದೆಯೇ|ಇದೆನಾ|ಹುಡುಕಿ|ತೋರಿಸಿ|ನಮ್ಮಲ್ಲಿ|ಅಂಗಡಿಯಲ್ಲಿ|क्या हमारे पास|हमारे पास|है क्या|ढूंढो|खोजो|चेक करो|है|क्या)/gi, '')
          .replace(/[?.!]/g, '')
          .trim();

    const mapped = findMappedFood(query || lower);
    if (mapped) {
      query = mapped.canonical;
    }

    const qLower = query.toLowerCase();
    const found = existingFoodItems.filter(
      i =>
        i.status === 'active' &&
        i.quantity > 0 &&
        (i.name.toLowerCase().includes(qLower) || qLower.includes(i.name.toLowerCase()))
    );

    if (found.length > 0) {
      const match = found[0];
      const days = calculateDaysRemaining(match.expiryDate, currentDate);
      const locLabel = STORAGE_LABELS[language][match.storageLocation] || match.storageLocation;
      const responseSpeech =
        language === 'kn-IN'
          ? `ಹೌದು, ನಿಮ್ಮ ${locLabel} ನಲ್ಲಿ ${match.quantity} ${match.unit} ${match.name} ಇದೆ (${days < 0 ? 'ಅವಧಿ ಮುಗಿದಿದೆ' : `${days} ದಿನಗಳು ಬಾಕಿ`}).`
          : language === 'hi-IN'
          ? `हां, आपके ${locLabel} में ${match.quantity} ${match.unit} ${match.name} उपलब्ध है (${days < 0 ? 'एक्सपायर हो चुका है' : `${days} दिन बाकी`})।`
          : `Yes, you have ${match.quantity} ${match.unit} of ${match.name} in ${match.storageLocation}, ${days < 0 ? 'which is expired' : days === 0 ? 'which expires today' : `expiring in ${days} days`}.`;

      return {
        type: 'CHECK_ITEM',
        rawTranscript: text,
        targetItemName: match.name,
        responseSpeech
      };
    }

    const missingName = query || text;
    const responseSpeech =
      language === 'kn-IN'
        ? `ಇಲ್ಲ, ನಿಮ್ಮ ಸ್ಟಾಕ್‌ನಲ್ಲಿ ${missingName} ಇಲ್ಲ.`
        : language === 'hi-IN'
        ? `नहीं, आपके स्टॉक में ${missingName} उपलब्ध नहीं है।`
        : `No, ${missingName} is currently out of stock. Add it to your Reorder List?`;

    return {
      type: 'CHECK_ITEM',
      rawTranscript: text,
      targetItemName: missingName,
      responseSpeech
    };
  }

  // 3. DEDUCT / SALE / USE
  const enUseMatch = lower.match(/(?:use|used|sold|sale|deduct|finish|consume)\s+(?:(\d+(?:\.\d+)?)\s+)?(.+)/i);
  const knUse = lower.includes('ಬಳಸಿದ್ದೇನೆ') || lower.includes('ಮಾರಾಟ') || lower.includes('ಬಳಸಿ');
  const hiUse = lower.includes('बेचा') || lower.includes('इस्तेमाल किया') || lower.includes('खत्म');

  if ((enUseMatch && !lower.startsWith('add')) || knUse || hiUse) {
    const qtyMatch = lower.match(/(\d+(?:\.\d+)?)/);
    const qty = enUseMatch?.[1]
      ? parseFloat(enUseMatch[1])
      : qtyMatch?.[1]
      ? parseFloat(qtyMatch[1])
      : 1;
    let target = enUseMatch?.[2]
      ? enUseMatch[2].replace(/(?:from|in)?\s+(?:stock|warehouse|shelf|inventory|store)/i, '').trim()
      : lower
          .replace(/(?:\d+(?:\.\d+)?|ಬಳಸಿದ್ದೇನೆ|ಮಾರಾಟ|ಬಳಸಿ|बेचा|इस्तेमाल किया|खत्म|ಪ್ಯಾಕೆಟ್|ಕೆಜಿ|पैकेट|किलो)/gi, '')
          .trim();

    const mapped = findMappedFood(target || lower);
    if (mapped) target = mapped.canonical;

    const responseSpeech =
      language === 'kn-IN'
        ? `${qty} ${target} ಮಾರಾಟ / ಬಳಕೆ ಎಂದು ದಾಖಲಿಸಲು ಸಿದ್ಧವಾಗಿದೆ.`
        : language === 'hi-IN'
        ? `${qty} ${target} बिक्री / उपयोग के रूप में दर्ज करने के लिए तैयार है।`
        : `Ready to deduct ${qty} of ${target} as sold or used stock.`;

    return {
      type: 'USE_ITEM',
      rawTranscript: text,
      targetItemName: target,
      targetQuantity: qty,
      responseSpeech
    };
  }

  // 5. REORDER / PROCUREMENT LIST
  if (
    lower.includes('reorder') ||
    lower.includes('shopping list') ||
    lower.includes('to buy') ||
    lower.includes('order list') ||
    lower.includes('ಖರೀದಿ ಪಟ್ಟಿ') ||
    lower.includes('खरीदना है')
  ) {
    let clean = lower
      .replace(/add\s+/i, '')
      .replace(/to (?:the\s+|my\s+)?(?:reorder|shopping|order) list/i, '')
      .replace(/(?:ಖರೀದಿ ಪಟ್ಟಿಗೆ|ಸೇರಿಸಿ|खरीदना है|जोड़ें)/gi, '')
      .trim();

    const mapped = findMappedFood(clean || lower);
    if (mapped) clean = mapped.canonical;

    const responseSpeech =
      language === 'kn-IN'
        ? `${clean} ಅನ್ನು ಮರು-ಆರ್ಡರ್ ಪಟ್ಟಿಗೆ ಸೇರಿಸಲು ಸಿದ್ಧವಾಗಿದೆ.`
        : language === 'hi-IN'
        ? `${clean} को रीऑर्डर लिस्ट में जोड़ने के लिए तैयार है।`
        : `Added ${clean} to your Reorder & Procurement List.`;

    return {
      type: 'ADD_SHOPPING',
      rawTranscript: text,
      targetItemName: clean || text,
      responseSpeech
    };
  }

  // 6. DEFAULT / ADD PACKAGED ITEM
  let quantity = 1;
  const qtyMatch = lower.match(/(\d+(?:\.\d+)?)/);
  if (qtyMatch && qtyMatch[1]) {
    const parsedQty = parseFloat(qtyMatch[1]);
    if (!isNaN(parsedQty) && parsedQty > 0) {
      quantity = parsedQty;
    }
  }

  let unit = 'Packets';
  for (const item of UNIT_PATTERNS) {
    if (item.pattern.test(lower)) {
      unit = item.unit;
      break;
    }
  }

  let storageLocation: StorageLocation = 'Warehouse / Dry Storage';
  for (const [loc, keys] of Object.entries(STORAGE_KEYWORDS)) {
    if (keys.some(k => lower.includes(k.toLowerCase()))) {
      storageLocation = loc as StorageLocation;
      break;
    }
  }

  let price = 100;
  const priceMatch =
    lower.match(/(?:for|price|rs\.?|inr|₹|ರೂಪಾಯಿ|रुपये)\s*(\d+)/i) ||
    lower.match(/(\d+)\s*(?:rupees|rs|ರೂಪಾಯಿ|रुपये)/i);
  if (priceMatch && priceMatch[1]) {
    price = parseInt(priceMatch[1], 10);
  }

  const mappedFood = findMappedFood(lower);

  let name = normalized
    .replace(/^(?:add|put|store|stock)\s+/i, '')
    .replace(/(?:ನಲ್ಲಿ|ಒಳಗೆ|ದಲ್ಲಿ|ಗಳಲ್ಲಿ|ಮೇಲೆ)/g, ' ')
    .replace(/(?:ಸೇರಿಸಿ|ಹಾಕಿ|ಇಡಿ|ಆಡ್ ಮಾಡಿ|ಆಡ್)/g, ' ')
    .replace(/(?:जोड़ें|डालें|रखें|ऐड करें|ऐड|करें|में|पर|के अंदर)/g, ' ')
    .replace(/(?:ಫ್ರಿಡ್ಜ್‌?|ಫ್ರಿಜ್|ಫ್ರೀಜರ್‌?|ಕಪಾಟು|ಗೋದಾಮು|ಶೆಲ್ಫ್|ಕೌಂಟರ್)/g, ' ')
    .replace(/(?:फ्रिज|फ्रीज|फ्रीजर|अलमारी|गोदाम|शेल्फ|काउंटर)/g, ' ')
    .replace(/(?:ಪ್ಯಾಕೆಟ್‌?(?:ಗಳು)?|ಪ್ಯಾಕ್|ಬಾಕ್ಸ್|ಕಾರ್ಟನ್|ಚೀಲ|ಕೆಜಿ|ಗ್ರಾಂ|ಲೀಟರ್|ಬಾಟಲ್|ತುಂಡು(?:ಗಳು)?|ಪೀಸ್)/g, ' ')
    .replace(/(?:पैकेट|पैक|बॉक्स|कार्टन|बैग|किलो(?:ग्राम)?|केजी|ग्राम|लीटर|बोतल|पीस)/g, ' ')
    .replace(/(?:in|into|to|inside|on)\s+(?:the\s+)?(?:fridge|refrigerator|freezer|warehouse|shelf|display|cupboard|pantry|counter)/gi, ' ')
    .replace(/(?:expiring|expires?)\s+(?:in\s+)?(?:\d+\s+(?:days?|months?|weeks?)|tomorrow|today|next week)/gi, ' ')
    .replace(/(?:for\s+\d+\s*(?:rupees|rs)?)/gi, ' ')
    .replace(/\d+(?:\.\d+)?\s*(?:packets?|pkts?|packs?|boxes?|cartons?|bags?|kg|kgs|g|grams?|litres?|liters?|ml|pieces?|pcs|cans?|bottles?|jars?)/gi, ' ')
    .replace(/\b(?:of|the|a|an)\b/gi, ' ')
    .replace(/\d+(?:\.\d+)?/g, ' ')
    .replace(/[?.!,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let category: FoodCategory = 'Other Packaged';
  let detectedCategory = false;

  if (mappedFood) {
    name = mappedFood.canonical;
    category = mappedFood.category;
    detectedCategory = true;
  } else {
    if (!name || name.length < 2) {
      for (const [, words] of Object.entries(CATEGORY_KEYWORDS)) {
        for (const word of words) {
          if (lower.includes(word.toLowerCase())) {
            name = word.charAt(0).toUpperCase() + word.slice(1);
            break;
          }
        }
        if (name && name.length >= 2) break;
      }
      if (!name || name.length < 2) {
        name =
          language === 'kn-IN'
            ? 'ಪ್ಯಾಕೇಜ್ ಉತ್ಪನ್ನ'
            : language === 'hi-IN'
            ? 'पैकेज्ड उत्पाद'
            : 'Packaged Product';
      }
    } else if (/^[a-zA-Z\s]+$/.test(name)) {
      name = name
        .split(' ')
        .filter(Boolean)
        .map(w => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }

    for (const [cat, words] of Object.entries(CATEGORY_KEYWORDS)) {
      if (words.some(w => lower.includes(w.toLowerCase()))) {
        category = cat as FoodCategory;
        detectedCategory = true;
        break;
      }
    }

    if (!detectedCategory) {
      for (const [key, est] of Object.entries(SHELF_LIFE_ESTIMATES)) {
        if (name.toLowerCase().includes(key.toLowerCase())) {
          category = est.category;
          storageLocation = est.storage;
          break;
        }
      }
    }
  }

  const expiryDate = parseRelativeExpiry(lower, currentDate);
  const locLabel = STORAGE_LABELS[language][storageLocation] || storageLocation;

  const responseSpeech =
    language === 'kn-IN'
      ? `${quantity} ${unit} ${name} ಅನ್ನು ${locLabel} ಗೆ ಸೇರಿಸಲು ಸಿದ್ಧವಾಗಿದೆ (ಅವಧಿ: ${expiryDate}).`
      : language === 'hi-IN'
      ? `${quantity} ${unit} ${name} को ${locLabel} में जोड़ने के लिए तैयार है (एक्सपायरी: ${expiryDate})।`
      : `Ready to add ${quantity} ${unit} of ${name} to ${storageLocation}, expiring on ${expiryDate}.`;

  return {
    type: 'ADD_ITEM',
    rawTranscript: text,
    responseSpeech,
    itemData: {
      name,
      category,
      quantity,
      unit,
      storageLocation,
      expiryDate,
      price
    }
  };
}
