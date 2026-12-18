import React, { useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  X,
  AlertCircle,
  Languages,
  ArrowRight
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { FoodItem, ShoppingItem } from '../types';
import {
  parseVoiceCommand,
  ParsedVoiceCommand,
  VoiceLanguage
} from '../utils/voiceAssistantParser';
import { formatDate, formatCurrency } from '../utils/expiryCalculator';

interface VoiceAssistantModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentDate: string;
  foodItems: FoodItem[];
  onAddItem: (item: Omit<FoodItem, 'id' | 'status'>) => void;
  onConsumeItem: (id: string, qty: number) => void;
  onAddShoppingItem: (item: Omit<ShoppingItem, 'id' | 'status' | 'addedDate'>) => void;
  onNavigate: (tab: string) => void;
  onOpenAddModalWithName?: (name: string) => void;
  onSearchInventory?: (query: string) => void;
}

const VOICE_LANG_STORAGE_KEY = 'freshkeep_voice_lang_v1';

interface LanguageCopy {
  code: VoiceLanguage;
  label: string;
  nativeLabel: string;
  welcome: string;
  listeningPrompt: string;
  tapToStart: string;
  tapToFinish: string;
  spokenLabel: string;
  inputPlaceholder: string;
  examplesLabel: string;
  examples: string[];
  confirmAddBtn: string;
  closeBtn: string;
}

const LANGUAGE_CONFIG: Record<VoiceLanguage, LanguageCopy> = {
  'en-IN': {
    code: 'en-IN',
    label: 'English',
    nativeLabel: 'English',
    welcome:
      'Tap the microphone and speak your packaged product command (e.g., "Add 10 packets of Milk in refrigerator" or "What is expiring soon?").',
    listeningPrompt: 'Listening in English... Speak clearly into your microphone.',
    tapToStart: 'Tap to start speaking',
    tapToFinish: 'Listening... Tap to finish',
    spokenLabel: 'Spoken Words (Live Transcript):',
    inputPlaceholder: 'Spoken words appear here (or type a command)',
    examplesLabel: 'Example packaged stock phrases:',
    examples: [
      'Add 10 packets of Milk in refrigerator',
      'Add 5 bags of Basmati Rice in warehouse',
      'Add 12 packets of Biscuits on display shelf',
      'What is expiring soon?'
    ],
    confirmAddBtn: 'Confirm & Add to Business Inventory',
    closeBtn: 'Close'
  },
  'kn-IN': {
    code: 'kn-IN',
    label: 'Kannada',
    nativeLabel: 'ಕನ್ನಡ',
    welcome:
      'ಮೈಕ್ರೊಫೋನ್ ಒತ್ತಿ ಕನ್ನಡದಲ್ಲಿ ಮಾತನಾಡಿ (ಉದಾ: "10 ಪ್ಯಾಕೆಟ್ ಹಾಲು ಫ್ರಿಡ್ಜ್‌ನಲ್ಲಿ ಸೇರಿಸಿ" ಅಥವಾ "5 ಬ್ಯಾಗ್ ಅಕ್ಕಿ ಗೋದಾಮಿನಲ್ಲಿ ಸೇರಿಸಿ").',
    listeningPrompt: 'ಕನ್ನಡದಲ್ಲಿ ಕೇಳಿಸಿಕೊಳ್ಳಲಾಗುತ್ತಿದೆ... ಸ್ಪಷ್ಟವಾಗಿ ಮಾತನಾಡಿ.',
    tapToStart: 'ಮಾತನಾಡಲು ಒತ್ತಿರಿ',
    tapToFinish: 'ಕೇಳಿಸಿಕೊಳ್ಳುತ್ತಿದೆ... ನಿಲ್ಲಿಸಲು ಒತ್ತಿರಿ',
    spokenLabel: 'ಮಾತನಾಡಿದ ಪದಗಳು (ಲೈವ್ ಪಠ್ಯ):',
    inputPlaceholder: 'ಮಾತನಾಡಿದ ಪದಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ (ಅಥವಾ ಟೈಪ್ ಮಾಡಿ)',
    examplesLabel: 'ಪ್ರಯತ್ನಿಸಬಹುದಾದ ಕನ್ನಡ ವಾಕ್ಯಗಳು:',
    examples: [
      '10 ಪ್ಯಾಕೆಟ್ ಹಾಲು ಫ್ರಿಡ್ಜ್‌ನಲ್ಲಿ ಸೇರಿಸಿ',
      '12 ಪ್ಯಾಕೆಟ್ ಬಿಸ್ಕೆಟ್ ಶೆಲ್ಫ್ ನಲ್ಲಿ ಸೇರಿಸಿ',
      'ಬೇಗ ಹಾಳಾಗುವ ಉತ್ಪನ್ನ ಯಾವುದು?',
      'ಹಾಲು ಇದೆಯಾ?'
    ],
    confirmAddBtn: 'ದೃಢೀಕರಿಸಿ ಮತ್ತು ಸ್ಟಾಕ್‌ಗೆ ಸೇರಿಸಿ',
    closeBtn: 'ಮುಚ್ಚಿ'
  },
  'hi-IN': {
    code: 'hi-IN',
    label: 'Hindi',
    nativeLabel: 'हिन्दी',
    welcome:
      'माइक दबाएं और हिन्दी में बोलें (जैसे: "10 पैकेट दूध फ्रिज में जोड़ें" या "12 पैकेट बिस्कुट शेल्फ में जोड़ें")।',
    listeningPrompt: 'हिन्दी में सुन रहे हैं... कृपया साफ़ बोलें।',
    tapToStart: 'बोलने के लिए दबाएं',
    tapToFinish: 'सुन रहे हैं... रोकने के लिए दबाएं',
    spokenLabel: 'बोले गए शब्द (लाइव):',
    inputPlaceholder: 'बोले गए शब्द यहाँ दिखेंगे (या टाइप करें)',
    examplesLabel: 'आज़माने के लिए हिन्दी वाक्य:',
    examples: [
      '10 पैकेट दूध फ्रिज में जोड़ें',
      '12 पैकेट बिस्कुट शेल्फ में जोड़ें',
      'जल्दी एक्सपायर होने वाले उत्पाद क्या हैं?',
      'क्या हमारे पास दूध है?'
    ],
    confirmAddBtn: 'पुष्टि करें और स्टॉक में जोड़ें',
    closeBtn: 'बंद करें'
  }
};

function getInitialVoiceLanguage(): VoiceLanguage {
  try {
    const saved = localStorage.getItem(VOICE_LANG_STORAGE_KEY);
    if (saved === 'en-IN' || saved === 'kn-IN' || saved === 'hi-IN') {
      return saved;
    }
  } catch {}
  return 'en-IN';
}

export const VoiceAssistantModal: React.FC<VoiceAssistantModalProps> = ({
  isOpen,
  onClose,
  currentDate,
  foodItems,
  onAddItem,
  onConsumeItem,
  onAddShoppingItem,
  onNavigate,
  onSearchInventory
}) => {
  const [language, setLanguage] = useState<VoiceLanguage>(getInitialVoiceLanguage);
  const [isListening, setIsListening] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [parsedResult, setParsedResult] = useState<ParsedVoiceCommand | null>(null);
  const [audioFeedbackEnabled, setAudioFeedbackEnabled] = useState(true);
  const [assistantMessage, setAssistantMessage] = useState<string>(
    LANGUAGE_CONFIG[getInitialVoiceLanguage()].welcome
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const recognitionRef = useRef<any>(null);
  const copy = LANGUAGE_CONFIG[language];

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, []);

  const speakText = (text: string, targetLang: VoiceLanguage = language) => {
    if (!audioFeedbackEnabled || typeof window === 'undefined' || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = targetLang;
      utterance.rate = 1.0;

      const voices = window.speechSynthesis.getVoices();
      if (voices && voices.length > 0) {
        const langPrefix = targetLang.split('-')[0].toLowerCase();
        const matchingVoice =
          voices.find(v => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
          voices.find(v => v.lang.toLowerCase().startsWith(langPrefix));
        if (matchingVoice) {
          utterance.voice = matchingVoice;
        }
      }

      window.speechSynthesis.speak(utterance);
    } catch {}
  };

  const stopListening = () => {
    setIsListening(false);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {}
      recognitionRef.current = null;
    }
  };

  const handleLanguageChange = (newLang: VoiceLanguage) => {
    stopListening();
    setLanguage(newLang);
    setErrorMessage(null);
    try {
      localStorage.setItem(VOICE_LANG_STORAGE_KEY, newLang);
    } catch {}

    if (liveTranscript.trim()) {
      handleProcessCommand(liveTranscript, newLang);
    } else {
      setAssistantMessage(LANGUAGE_CONFIG[newLang].welcome);
    }
  };

  const handleProcessCommand = (text: string, activeLang: VoiceLanguage = language) => {
    if (!text.trim()) return;

    const parsed = parseVoiceCommand(text, currentDate, foodItems, activeLang);
    setParsedResult(parsed);
    setAssistantMessage(parsed.responseSpeech);
    speakText(parsed.responseSpeech, activeLang);
  };

  const startListening = () => {
    if (isListening) {
      stopListening();
      if (liveTranscript.trim()) {
        handleProcessCommand(liveTranscript, language);
      }
      return;
    }

    setErrorMessage(null);
    setParsedResult(null);
    setLiveTranscript('');
    setAssistantMessage(copy.listeningPrompt);

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setErrorMessage(
        'Speech recognition is not supported in this browser. You can type commands or tap an example below.'
      );
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 3;
      recognition.lang = language;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event: any) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        const text = transcript.trim();
        if (text) {
          setLiveTranscript(text);
          handleProcessCommand(text, language);
        }
      };

      recognition.onerror = (err: any) => {
        if (err.error === 'no-speech') return;
        stopListening();
        setErrorMessage('Microphone input issue. Please ensure mic permissions are allowed.');
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      stopListening();
      setErrorMessage('Could not initialize microphone. Please check permissions.');
    }
  };

  const handleConfirmAction = () => {
    if (!parsedResult) return;

    if (parsedResult.type === 'ADD_ITEM' && parsedResult.itemData) {
      onAddItem({
        userId: '',
        purchaseDate: currentDate,
        ...parsedResult.itemData
      });
      try {
        confetti({ particleCount: 30, spread: 45, origin: { y: 0.7 } });
      } catch {}
      setAssistantMessage(
        language === 'kn-IN'
          ? `${parsedResult.itemData.name} ಸ್ಟಾಕ್‌ಗೆ ಸೇರಿಸಲಾಗಿದೆ.`
          : language === 'hi-IN'
          ? `${parsedResult.itemData.name} आपके बिज़नेस स्टॉक में जोड़ दिया गया है।`
          : `Added ${parsedResult.itemData.name} to business inventory.`
      );
      setTimeout(() => {
        onClose();
        onNavigate('inventory');
      }, 700);
    } else if (parsedResult.type === 'CHECK_EXPIRY') {
      onClose();
      onNavigate('expiry');
    } else if (parsedResult.type === 'CHECK_ITEM') {
      if (onSearchInventory) {
        onSearchInventory(parsedResult.targetItemName || liveTranscript);
      }
      onClose();
      onNavigate('inventory');
    } else if (parsedResult.type === 'USE_ITEM') {
      const target = (parsedResult.targetItemName || '').toLowerCase();
      const matched = foodItems.find(
        i =>
          i.status === 'active' &&
          i.quantity > 0 &&
          (i.name.toLowerCase().includes(target) || target.includes(i.name.toLowerCase()))
      );
      if (matched) {
        onConsumeItem(matched.id, parsedResult.targetQuantity || 1);
      }
      onClose();
      onNavigate('inventory');
    } else if (parsedResult.type === 'ADD_SHOPPING') {
      onAddShoppingItem({
        userId: '',
        itemName: parsedResult.targetItemName || liveTranscript,
        category: 'Other Packaged',
        quantity: 10,
        unit: 'Packets',
        priority: 'Medium',
        estimatedPrice: 250
      });
      onClose();
      onNavigate('shopping');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-emerald-200 overflow-hidden max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="bg-gradient-to-r from-emerald-700 via-teal-700 to-sky-700 px-5 py-3.5 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center">
              <Mic className="w-4 h-4 text-[#ffd200]" />
            </span>
            <h3 className="font-bold text-white text-sm">
              Quick Stock Voice Entry
            </h3>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setAudioFeedbackEnabled(!audioFeedbackEnabled)}
              className="p-1.5 text-white/85 hover:text-white hover:bg-white/15 rounded-lg transition-colors cursor-pointer"
              title={audioFeedbackEnabled ? 'Audio enabled' : 'Muted'}
            >
              {audioFeedbackEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <button
              onClick={() => {
                stopListening();
                onClose();
              }}
              className="p-1.5 text-white/85 hover:text-white hover:bg-white/15 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 text-xs">
          <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-sky-50 border border-emerald-200 rounded-xl p-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-emerald-900 font-semibold pl-1">
              <Languages className="w-3.5 h-3.5 text-teal-600 shrink-0" />
              <span className="text-[11px]">Language:</span>
            </div>
            <div className="grid grid-cols-3 gap-1 flex-1">
              {(['en-IN', 'kn-IN', 'hi-IN'] as VoiceLanguage[]).map(langCode => {
                const cfg = LANGUAGE_CONFIG[langCode];
                const isSelected = language === langCode;
                const activeClasses =
                  langCode === 'en-IN'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : langCode === 'kn-IN'
                    ? 'bg-amber-500 text-slate-950 shadow-xs'
                    : 'bg-sky-600 text-white shadow-xs';
                return (
                  <button
                    key={langCode}
                    type="button"
                    onClick={() => handleLanguageChange(langCode)}
                    className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer text-center ${
                      isSelected
                        ? activeClasses
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                    }`}
                    title={`Switch voice input to ${cfg.label}`}
                  >
                    {cfg.nativeLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="text-center py-1">
            <button
              onClick={startListening}
              className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto transition-all cursor-pointer shadow-md ${
                isListening
                  ? 'bg-gradient-to-br from-rose-500 to-orange-500 text-white ring-4 ring-rose-200'
                  : 'bg-gradient-to-br from-emerald-500 via-teal-500 to-sky-500 text-white hover:brightness-110 ring-4 ring-emerald-100'
              }`}
              title={isListening ? copy.tapToFinish : copy.tapToStart}
            >
              {isListening ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
            </button>
            <p className="mt-2 text-xs font-semibold text-slate-700">
              {isListening ? copy.tapToFinish : copy.tapToStart}
            </p>
          </div>

          <div className="bg-gradient-to-r from-amber-50/80 to-emerald-50/70 p-3 rounded-xl border border-amber-200/80 text-slate-800 leading-relaxed text-xs">
            {assistantMessage}
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              {copy.spokenLabel}
            </label>
            <input
              type="text"
              placeholder={isListening ? copy.listeningPrompt : copy.inputPlaceholder}
              value={liveTranscript}
              onChange={e => {
                setLiveTranscript(e.target.value);
                handleProcessCommand(e.target.value, language);
              }}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {errorMessage && (
            <div className="flex items-center gap-1.5 p-2.5 bg-amber-50 text-amber-800 rounded-lg text-xs border border-amber-200">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {parsedResult?.type === 'ADD_ITEM' && parsedResult.itemData && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg space-y-1.5">
              <div className="font-semibold text-emerald-900 text-xs flex items-center justify-between">
                <span>Recognized Packaged Product:</span>
                <span className="font-medium text-[11px] text-emerald-700">
                  {parsedResult.itemData.category}
                </span>
              </div>
              <div className="text-xs text-emerald-800 tabular-nums">
                <strong>{parsedResult.itemData.name}</strong> · {parsedResult.itemData.quantity}{' '}
                {parsedResult.itemData.unit} in {parsedResult.itemData.storageLocation}
              </div>
              <div className="text-[11px] text-emerald-700 tabular-nums">
                Expires: {formatDate(parsedResult.itemData.expiryDate)} ·{' '}
                {formatCurrency(parsedResult.itemData.price)}
              </div>
              <button
                onClick={handleConfirmAction}
                className="w-full mt-2 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-semibold transition-colors cursor-pointer"
              >
                {copy.confirmAddBtn}
              </button>
            </div>
          )}

          {parsedResult && parsedResult.type !== 'ADD_ITEM' && parsedResult.type !== 'UNKNOWN' && (
            <button
              type="button"
              onClick={handleConfirmAction}
              className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
            >
              <span>
                {parsedResult.type === 'CHECK_EXPIRY'
                  ? language === 'kn-IN'
                    ? 'ಅವಧಿ ಎಚ್ಚರಿಕೆಗಳನ್ನು ನೋಡಿ'
                    : language === 'hi-IN'
                    ? 'एक्सपायरी अलर्ट देखें'
                    : 'View Expiry Alerts'
                  : parsedResult.type === 'CHECK_ITEM'
                  ? language === 'kn-IN'
                    ? 'ಸ್ಟಾಕ್‌ನಲ್ಲಿ ಹುಡುಕಿ'
                    : language === 'hi-IN'
                    ? 'स्टॉक में खोजें'
                    : 'Search Business Inventory'
                  : parsedResult.type === 'USE_ITEM'
                  ? language === 'kn-IN'
                    ? 'ಸ್ಟಾಕ್ ಕಡಿತಗೊಳಿಸಿ'
                    : language === 'hi-IN'
                    ? 'स्टॉक अपडेट करें'
                    : 'Record Sale / Usage Deduction'
                  : language === 'kn-IN'
                  ? 'ಮರು-ಆರ್ಡರ್ ಪಟ್ಟಿಗೆ ಸೇರಿಸಿ'
                  : language === 'hi-IN'
                  ? 'रीऑर्डर लिस्ट में जोड़ें'
                  : 'Add to Reorder List'}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="pt-2 border-t border-slate-100">
            <span className="text-[11px] text-slate-400 block mb-1.5">
              {copy.examplesLabel}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {copy.examples.map(example => (
                <button
                  key={example}
                  type="button"
                  onClick={() => {
                    setLiveTranscript(example);
                    handleProcessCommand(example, language);
                  }}
                  className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded text-[11px] transition-colors cursor-pointer text-left"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-100">
          <button
            onClick={() => {
              stopListening();
              onClose();
            }}
            className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
          >
            {copy.closeBtn}
          </button>
        </div>
      </div>
    </div>
  );
};
