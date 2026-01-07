import React, { useState, useEffect, useRef, useCallback } from 'react';
import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  signInAnonymously, 
  onAuthStateChanged,
  signInWithCustomToken,
  signOut,
  updateProfile
} from 'firebase/auth';
import { 
  getFirestore, 
  collection, 
  addDoc, 
  onSnapshot, 
  doc,
  serverTimestamp,
  getDocs,     
  writeBatch   
} from 'firebase/firestore';
import { 
  Mic, 
  MicOff, 
  Send, 
  User, 
  Smartphone, 
  MessageSquare, 
  RefreshCw,
  Sparkles,
  Wand2,
  Trash2,
  LogOut, 
  ChevronLeft,
  CheckCircle2,
  History,
  X,
  AlertTriangle,
  Volume2,
  VolumeX,
  ArrowRight,
  Ear,
  Keyboard
} from 'lucide-react';

// --- Firebase Initialization ---
let firebaseConfig;

// この環境（Canvas）では自動設定を使い、外部（StackBlitzなど）では手動設定を使います
if (typeof __firebase_config !== 'undefined') {
  firebaseConfig = JSON.parse(__firebase_config);
} else {
  // 【重要】StackBlitz/Vercel等で動かす場合は、以下の設定を自分のものに書き換えてください
  firebaseConfig = {
    apiKey: "AIzaSyDKPKDSkce5vqZxWUbaFQNxSw4q5IhQKM0",       
    authDomain: "my-chat.firebaseapp.com", 
    projectId: "my-chat",                  
    storageBucket: "my-chat.firebasestorage.app", 
    messagingSenderId: "123456789",        
    appId: "1:123456789:web:xxxxxx"        
  };
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
// @ts-ignore
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

// --- Gemini API Helper ---
// 【重要】StackBlitz等で動かす場合は、ここに自分のGemini APIキーを入れてください ("AIzaSy...")
// このプレビュー環境では空文字""のままで動作します
const apiKey = "AIzaSyBkCGSRJLbFzNdARWqSsejUFzYS-ihogEw"; 

const callGemini = async (prompt: string): Promise<string> => {
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      }
    );

    if (!response.ok) {
      throw new Error(`Gemini API Error: ${response.statusText}`);
    }

    const data = await response.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  } catch (error) {
    console.error("Gemini API call failed:", error);
    return "";
  }
};

// --- Sound & Speech Helper ---
let audioCtx: AudioContext | null = null;

const initAudioContext = () => {
  if (!audioCtx) {
    // @ts-ignore
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) {
      audioCtx = new AudioContext();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(e => console.error("Audio resume failed", e));
  }
};

const playNotificationSound = () => {
  try {
    initAudioContext();
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(440, audioCtx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.15);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.15);
  } catch (e) {
    console.error("Sound play failed", e);
  }
};

// テキスト読み上げ (TTS)
const speakText = (text: string) => {
  if (!('speechSynthesis' in window)) return;
  
  // 既存の読み上げをキャンセル
  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'ja-JP';
  utterance.rate = 1.0; // 速度
  utterance.pitch = 1.0; // 高さ
  utterance.volume = 1.0;

  window.speechSynthesis.speak(utterance);
};

const triggerVibration = () => {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    navigator.vibrate([100, 50, 100]);
  }
};

// --- Types ---
type Role = 'sender' | 'receiver' | null; // sender=Hearing(Voice), receiver=Deaf(Text)

interface UserProfile {
  uid: string;
  displayName: string | null;
  photoURL: string | null;
}

interface Message {
  id: string;
  text: string;
  role: 'sender' | 'receiver';
  type: 'text' | 'emoji' | 'preset';
  user?: UserProfile; 
  timestamp: any;
  createdAt: number;
}

// --- Speech Recognition Hook ---
const useSpeechRecognition = () => {
  const [text, setText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);
  const isListeningRef = useRef(false);

  useEffect(() => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      console.warn('Speech recognition not supported');
      return;
    }

    // @ts-ignore
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'ja-JP';

    recognition.onresult = (event: any) => {
      let finalTranscript = '';
      let interimTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript;
        } else {
          interimTranscript += event.results[i][0].transcript;
        }
      }
      if (finalTranscript || interimTranscript) {
        setText(prev => finalTranscript + interimTranscript);
      }
    };

    recognition.onend = () => {
      if (isListeningRef.current) {
        try {
          recognition.start();
        } catch (e) {
          setIsListening(false);
          isListeningRef.current = false;
        }
      } else {
        setIsListening(false);
      }
    };

    recognition.onerror = (event: any) => {
        if (event.error !== 'no-speech') {
            console.error("Speech recognition error", event.error);
            setIsListening(false);
            isListeningRef.current = false;
        }
    };

    recognitionRef.current = recognition;

    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
    };
  }, []);

  const toggleListening = useCallback(() => {
    initAudioContext();
    if (!recognitionRef.current) {
        alert("このブラウザは音声認識に対応していません。Chrome推奨です。");
        return;
    }
    if (isListening) {
      isListeningRef.current = false;
      recognitionRef.current.stop();
      setIsListening(false);
    } else {
      try {
        setText('');
        isListeningRef.current = true;
        recognitionRef.current.start();
        setIsListening(true);
      } catch (e) {
        isListeningRef.current = false;
      }
    }
  }, [isListening]);

  return { text, setText, isListening, toggleListening };
};

// --- Components ---

// 0. Login Screen
const LoginScreen = ({ setUser }: { setUser: (user: any) => void }) => {
  const [guestName, setGuestName] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const handleGuestLogin = async () => {
    initAudioContext();
    if (!guestName.trim()) {
      alert("名前を入力してください");
      return;
    }
    setIsLoggingIn(true);
    try {
      // プレビュー環境でカスタムトークンがある場合の処理
      // @ts-ignore
      if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
        // @ts-ignore
        await signInWithCustomToken(auth, __initial_auth_token);
      } else {
        await signInAnonymously(auth);
      }
      
      if (auth.currentUser) {
        await updateProfile(auth.currentUser, { displayName: guestName });
        setUser({ ...auth.currentUser, displayName: guestName });
      }
    } catch (error: any) {
      alert(`ログイン失敗: ${error.message}`);
      setIsLoggingIn(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-[100dvh] bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 p-4 font-sans text-white">
      <div className="bg-white/10 backdrop-blur-lg border border-white/20 p-8 rounded-3xl shadow-2xl max-w-md w-full text-center animate-fade-in">
        <div className="bg-white w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6 shadow-lg">
          <Ear size={40} className="text-indigo-600" />
        </div>
        <h1 className="text-3xl font-bold mb-2 text-white drop-shadow-sm">
          Communication<br/>Assistant
        </h1>
        <p className="text-indigo-100 mb-8 font-medium">声と文字をつなぐツール</p>

        <div className="space-y-4">
          <input 
            type="text" 
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
            placeholder="お名前を入力"
            className="w-full px-6 py-4 rounded-2xl border-2 border-transparent bg-white/90 focus:bg-white focus:border-white text-slate-800 placeholder:text-slate-400 text-center font-bold text-lg outline-none transition-all shadow-inner"
            onKeyDown={(e) => e.key === 'Enter' && handleGuestLogin()}
          />
          <button
            onClick={handleGuestLogin}
            disabled={isLoggingIn}
            className="w-full bg-indigo-600 text-white px-6 py-4 rounded-2xl font-bold text-lg hover:bg-indigo-700 transition-all active:scale-95 disabled:opacity-70 disabled:cursor-not-allowed shadow-lg flex items-center justify-center gap-2"
          >
            {isLoggingIn ? '準備中...' : <>はじめる <ArrowRight size={20} /></>}
          </button>
        </div>
      </div>
    </div>
  );
};

// 1. Role Selection Screen (Barrier-Free Edition)
const RoleSelector = ({ onSelect, user }: { onSelect: (role: Role) => void, user: any }) => (
  <div className="flex flex-col items-center justify-center min-h-[100dvh] bg-slate-50 p-4 font-sans relative overflow-hidden">
    <div className="absolute top-0 left-0 w-full h-64 bg-gradient-to-b from-indigo-600 to-slate-50 rounded-b-[3rem] shadow-lg z-0"></div>
    <div className="absolute top-4 right-4 flex items-center gap-3 z-10">
       <button onClick={() => signOut(auth)} className="p-3 bg-white/90 backdrop-blur rounded-full text-slate-400 hover:text-red-500 hover:bg-red-50 transition-all shadow-md" title="ログアウト"><LogOut size={20} /></button>
    </div>
    <div className="z-10 w-full max-w-4xl flex flex-col items-center">
      <h1 className="text-3xl md:text-4xl font-bold text-white mb-2 text-center drop-shadow-md">会話の方法を選んでください</h1>
      <p className="text-indigo-100 mb-10 font-medium">どちらの方法で伝えますか？</p>
      
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full">
        {/* Hearing Mode */}
        <button onClick={() => { initAudioContext(); onSelect('sender'); }} className="flex flex-col items-center p-8 bg-white rounded-3xl shadow-xl hover:shadow-2xl transition-all hover:-translate-y-2 group border-4 border-transparent hover:border-blue-200">
          <div className="p-6 bg-blue-50 rounded-full mb-6 group-hover:bg-blue-100 transition-colors ring-8 ring-blue-50/50">
            <Mic size={48} className="text-blue-600" />
          </div>
          <h2 className="text-2xl font-bold text-slate-800 mb-2">声で話す</h2>
          <p className="text-slate-500 text-center font-medium">
            (聴者の方)<br/>
            <span className="text-sm">話した言葉が文字になります。<br/>相手の返事は読み上げます。</span>
          </p>
        </button>

        {/* Deaf Mode */}
        <button onClick={() => { initAudioContext(); onSelect('receiver'); }} className="flex flex-col items-center p-8 bg-white rounded-3xl shadow-xl hover:shadow-2xl transition-all hover:-translate-y-2 group border-4 border-transparent hover:border-emerald-200">
          <div className="p-6 bg-emerald-50 rounded-full mb-6 group-hover:bg-emerald-100 transition-colors ring-8 ring-emerald-50/50">
            <Keyboard size={48} className="text-emerald-600" />
          </div>
          <h2 className="text-2xl font-bold text-slate-800 mb-2">文字で話す</h2>
          <p className="text-slate-500 text-center font-medium">
            (ろう・難聴の方)<br/>
            <span className="text-sm">相手の言葉が文字で出ます。<br/>文字やスタンプで返せます。</span>
          </p>
        </button>
      </div>
    </div>
  </div>
);

// 2. Hearing Person Screen (Voice Input + TTS)
const HearingScreen = ({ user, collectionName, onBack }: { user: any, collectionName: string, onBack: () => void }) => {
  const { text: recognizedText, setText: setRecognizedText, isListening, toggleListening } = useSpeechRecognition();
  const [inputText, setInputText] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [isRefining, setIsRefining] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true); 
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const isInitialMount = useRef(true);

  useEffect(() => {
    if (recognizedText) setInputText(recognizedText);
  }, [recognizedText]);

  useEffect(() => {
    if (!user) return;
    const q = collection(db, 'artifacts', appId, 'public', 'data', collectionName);
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const msgs: Message[] = [];
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const data = change.doc.data();
          // 自分以外のメッセージ、かつ新規
          if (data.user?.uid !== user.uid && !isInitialMount.current) {
            if (soundEnabled) {
              // 相手からのメッセージは読み上げる
              playNotificationSound();
              if (data.type === 'text' || data.type === 'preset') {
                speakText(data.text);
              } else if (data.type === 'emoji') {
                speakText("スタンプが届きました");
              }
            }
          }
        }
      });

      if (isInitialMount.current) isInitialMount.current = false;

      snapshot.docs.forEach((doc) => {
        const data = doc.data();
        msgs.push({ id: doc.id, text: data.text, role: data.role, type: data.type, user: data.user, timestamp: data.timestamp, createdAt: data.createdAt || 0 });
      });
      msgs.sort((a, b) => a.createdAt - b.createdAt);
      setMessages(msgs);
    });
    return () => unsubscribe();
  }, [user, collectionName, soundEnabled]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const toggleSound = () => {
    const newState = !soundEnabled;
    setSoundEnabled(newState);
    if (newState) {
      playNotificationSound();
      speakText("読み上げをオンにしました");
    }
  };

  const handleSend = async () => {
    if (!inputText.trim()) return;
    initAudioContext();
    try {
      await addDoc(collection(db, 'artifacts', appId, 'public', 'data', collectionName), {
        text: inputText,
        role: 'sender',
        type: 'text',
        user: { uid: user.uid, displayName: user.displayName || '聴者', photoURL: user.photoURL },
        timestamp: serverTimestamp(),
        createdAt: Date.now()
      });
      setInputText('');
      setRecognizedText(''); 
    } catch (e: any) {
      alert(`送信エラー: ${e.message}`);
    }
  };

  const handleRefineText = async () => {
    if (!inputText.trim() || isRefining) return;
    setIsRefining(true);
    const prompt = `以下のテキストを、誤字脱字を修正し、簡潔で分かりやすい日本語に書き直してください。出力は書き直したテキストのみにしてください。\n\nテキスト: ${inputText}`;
    try {
      const refined = await callGemini(prompt);
      if (refined) setInputText(refined.trim());
    } catch (e) { console.error(e); } finally { setIsRefining(false); }
  };

  const handleClearHistory = async () => {
    if (!window.confirm('会話履歴をすべて削除しますか？')) return;
    try {
      const q = collection(db, 'artifacts', appId, 'public', 'data', collectionName);
      const snapshot = await getDocs(q);
      const batch = writeBatch(db);
      snapshot.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    } catch (e) { console.error(e); }
  };

  return (
    <div className="flex flex-col h-[100dvh] bg-slate-100 overflow-hidden">
      <header className="bg-white/80 backdrop-blur-md border-b border-slate-200 px-4 py-3 flex justify-between items-center shadow-sm sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-500"><ChevronLeft size={24} /></button>
          <h2 className="font-bold text-lg text-slate-800 flex items-center gap-2"><Mic size={20} className="text-blue-500"/> 声で話す</h2>
        </div>
        <div className="flex items-center gap-3">
          <button onClick={toggleSound} className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold transition-all ${soundEnabled ? 'bg-blue-100 text-blue-700' : 'bg-slate-200 text-slate-500'}`}>
            {soundEnabled ? <><Volume2 size={16}/> 読み上げON</> : <><VolumeX size={16}/> OFF</>}
          </button>
          <button onClick={handleClearHistory} className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-full transition-all"><Trash2 size={20} /></button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 ? (
           <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-2"><MessageSquare size={48} className="opacity-20" /><p>メッセージ履歴はありません</p></div>
        ) : (
          messages.map((msg) => {
            const isMe = msg.user?.uid === user.uid;
            return (
              <div key={msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'} gap-2`}>
                {!isMe && <div className="flex-shrink-0 mt-1"><div className="w-8 h-8 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center font-bold text-xs">{msg.user?.displayName?.[0]}</div></div>}
                <div className={`max-w-[70%]`}>
                   {msg.user?.displayName && <div className={`text-[10px] text-slate-400 mb-1 ${isMe ? 'text-right mr-1' : 'ml-1'}`}>{msg.user.displayName}</div>}
                   <div className={`rounded-2xl px-4 py-3 ${isMe ? 'bg-blue-600 text-white rounded-br-none' : 'bg-white text-slate-800 shadow-sm rounded-bl-none border border-slate-200'}`}>
                    {msg.type === 'emoji' ? <span className="text-4xl">{msg.text}</span> : <p className="whitespace-pre-wrap text-lg">{msg.text}</p>}
                   </div>
                   <span className={`text-xs block mt-1 opacity-70 ${isMe ? 'text-right' : 'text-left'}`}>{new Date(msg.createdAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="bg-white border-t p-4 md:p-6 shadow-[0_-4px_20px_rgba(0,0,0,0.05)] z-10">
        <div className="max-w-4xl mx-auto flex flex-col gap-4">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <button onClick={toggleListening} className={`flex items-center gap-2 px-6 py-3 rounded-full transition-all font-bold shadow-md ${isListening ? 'bg-red-500 text-white animate-pulse ring-4 ring-red-200' : 'bg-slate-800 text-white hover:bg-slate-700'}`}>
                {isListening ? <><MicOff size={20} /> 停止する</> : <><Mic size={20} /> 話す</>}
              </button>
              {isListening && <span className="text-sm font-bold text-red-500 animate-pulse">聞き取り中...</span>}
            </div>
            <button onClick={() => setInputText('')} className="text-slate-400 hover:text-slate-600 flex items-center gap-1 text-sm"><RefreshCw size={14} /> クリア</button>
          </div>
          <div className="relative group">
            <textarea value={inputText} onChange={(e) => setInputText(e.target.value)} placeholder="話した言葉がここに入ります..." className="w-full p-4 pr-14 rounded-xl border-2 border-slate-200 focus:ring-4 focus:ring-blue-100 focus:border-blue-400 resize-none h-32 text-xl leading-relaxed shadow-inner bg-slate-50 font-medium" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }}} />
            <div className="absolute bottom-4 right-4 flex gap-2">
              <button onClick={handleRefineText} disabled={!inputText.trim() || isRefining} title="AI修正" className="p-3 bg-purple-100 text-purple-600 rounded-full hover:bg-purple-200 disabled:opacity-50 transition-colors shadow-sm">{isRefining ? <span className="animate-spin">✨</span> : <Sparkles size={20} />}</button>
              <button onClick={handleSend} disabled={!inputText.trim()} className="p-3 bg-blue-600 text-white rounded-full hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg transition-transform active:scale-95"><Send size={24} /></button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// 3. Deaf/Hard of Hearing Screen (Text Input + Large Display)
const DeafScreen = ({ user, collectionName, onBack }: { user: any, collectionName: string, onBack: () => void }) => {
  const [latestMessage, setLatestMessage] = useState<Message | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [aiReplies, setAiReplies] = useState<string[]>([]);
  const [isGeneratingReplies, setIsGeneratingReplies] = useState(false);
  const [sentFeedback, setSentFeedback] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false); 
  const messagesEndRef = useRef<HTMLDivElement>(null);
  
  const presetReplies = ["はい", "いいえ", "わかりました", "もう一度お願いします", "ありがとう", "筆談おねがいします"];
  const emojis = ["👍", "👌", "🙆‍♂️", "🙅‍♂️", "🙏", "❓"];

  useEffect(() => {
    if (!user) return;
    const q = collection(db, 'artifacts', appId, 'public', 'data', collectionName);
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const msgs: Message[] = [];
      let hasNew = false;
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const data = change.doc.data();
          if (data.user?.uid !== user.uid) hasNew = true;
        }
      });
      if (hasNew) triggerVibration(); // 通知音は出さずバイブレーションのみ（聞こえない前提のため）

      snapshot.docs.forEach((doc) => {
        const data = doc.data();
        msgs.push({ id: doc.id, text: data.text, role: data.role, type: data.type, user: data.user, timestamp: data.timestamp, createdAt: data.createdAt || 0 });
      });
      msgs.sort((a, b) => b.createdAt - a.createdAt);
      setMessages(msgs);

      const latestSenderMsg = msgs.find(m => m.role === 'sender'); // 聴者からのメッセージを探す
      if (latestSenderMsg && latestSenderMsg.id !== latestMessage?.id) {
        setLatestMessage(latestSenderMsg);
        setAiReplies([]);
      } else if (!latestSenderMsg) {
        setLatestMessage(null);
      }
    });
    return () => unsubscribe();
  }, [user, collectionName, latestMessage]);

  useEffect(() => {
    if (showHistory && messagesEndRef.current) messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
  }, [showHistory, messages]);

  const handleGenerateAiReplies = async () => {
    if (!latestMessage || isGeneratingReplies) return;
    setIsGeneratingReplies(true);
    const prompt = `以下のメッセージに対する返信候補を3つ作成してください。短く、丁寧な日本語で。\nメッセージ: "${latestMessage.text}"`;
    try {
      const result = await callGemini(prompt);
      const jsonMatch = result.match(/\[.*\]/s);
      if (jsonMatch) {
        const replies = JSON.parse(jsonMatch[0]);
        if (Array.isArray(replies)) setAiReplies(replies.slice(0, 3));
      }
    } catch (e) { console.error(e); } finally { setIsGeneratingReplies(false); }
  };

  const handleReply = async (text: string, type: 'text' | 'emoji' | 'preset') => {
    try {
      await addDoc(collection(db, 'artifacts', appId, 'public', 'data', collectionName), {
        text: text,
        role: 'receiver',
        type: type,
        user: { uid: user.uid, displayName: user.displayName || 'ろう者', photoURL: user.photoURL },
        timestamp: serverTimestamp(),
        createdAt: Date.now()
      });
      setInputText('');
      setSentFeedback(text);
      setTimeout(() => setSentFeedback(null), 3000);
    } catch (e: any) { alert(`送信エラー: ${e.message}`); }
  };

  return (
    <div className="flex flex-col h-[100dvh] bg-slate-50 relative overflow-hidden">
       <div className={`fixed top-20 left-1/2 transform -translate-x-1/2 z-50 transition-all duration-500 pointer-events-none ${sentFeedback ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4'}`}>
         <div className="bg-slate-800/90 backdrop-blur text-white px-6 py-3 rounded-full shadow-xl flex items-center gap-3"><CheckCircle2 className="text-green-400" size={20} /><div><span className="font-bold text-sm block">送信しました</span><span className="text-xs opacity-80 truncate max-w-[200px] block">{sentFeedback}</span></div></div>
       </div>

       <header className="bg-white border-b border-slate-100 px-4 py-3 flex justify-between items-center shadow-sm shrink-0 z-10 h-16">
         <div className="flex items-center gap-3">
            <button onClick={onBack} className="text-slate-500 flex items-center gap-1 text-sm font-medium hover:text-indigo-600 transition-colors"><ChevronLeft size={18}/></button>
            <button onClick={() => setShowHistory(!showHistory)} className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold transition-all ${showHistory ? 'bg-slate-800 text-white shadow-md' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{showHistory ? <X size={14}/> : <History size={14}/>}{showHistory ? '閉じる' : '履歴'}</button>
         </div>
         <div className="flex items-center gap-2 bg-slate-100 px-3 py-1 rounded-full">
             <div className="flex items-center gap-2"><span className="text-xs font-bold text-indigo-600 hidden md:inline-block">{user.displayName}</span><div className="w-6 h-6 bg-indigo-200 rounded-full flex items-center justify-center text-[10px] font-bold text-indigo-700">{user.displayName ? user.displayName[0] : 'G'}</div></div>
         </div>
       </header>

       <main className="flex-1 overflow-y-auto p-4 flex flex-col relative" style={{backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)', backgroundSize: '20px 20px'}}>
         {showHistory ? (
            <div className="flex-1 space-y-6 pb-4 animate-fade-in">
                {[...messages].reverse().map((msg) => { 
                    const isMe = msg.user?.uid === user.uid;
                    return (
                    <div key={msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'} gap-3`}>
                        {!isMe && <div className="flex-shrink-0 mt-auto"><div className="w-8 h-8 bg-indigo-100 text-indigo-600 rounded-full flex items-center justify-center text-xs font-bold">{msg.user?.displayName?.[0] || 'G'}</div></div>}
                        <div className={`max-w-[80%] flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                            {msg.user?.displayName && <span className={`text-[10px] text-slate-400 mb-1 ${isMe ? 'mr-1' : 'ml-1'}`}>{msg.user.displayName}</span>}
                            <div className={`px-4 py-2 shadow-sm relative text-sm ${isMe ? 'bg-indigo-600 text-white rounded-2xl rounded-br-none' : 'bg-white text-slate-800 border border-slate-100 rounded-2xl rounded-bl-none'}`}>{msg.type === 'emoji' ? <span className="text-3xl block p-1">{msg.text}</span> : <p className="whitespace-pre-wrap">{msg.text}</p>}</div>
                            <span className="text-[10px] text-slate-400 mt-1 px-1">{new Date(msg.createdAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                        </div>
                    </div>
                    );
                })}
                <div ref={messagesEndRef} />
            </div>
         ) : (
            <div className="flex-1 flex flex-col items-center justify-center h-full">
                {latestMessage ? (
                <div className="w-full max-w-2xl animate-float relative z-0 flex flex-col justify-center">
                    <div className="flex items-center justify-center gap-2 mb-4 opacity-80">
                    <div className="w-8 h-8 bg-indigo-100 text-indigo-600 rounded-full flex items-center justify-center text-xs font-bold">{latestMessage.user?.displayName?.[0] || 'S'}</div>
                    <span className="text-sm font-bold text-slate-600">{latestMessage.user?.displayName || '相手'}</span>
                    <span className="text-xs text-slate-400 bg-white px-2 py-1 rounded-full shadow-sm">{new Date(latestMessage.createdAt).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</span>
                    </div>
                    <div className="bg-white/80 backdrop-blur-sm rounded-[2.5rem] p-6 md:p-10 shadow-2xl border border-white/50 text-center relative overflow-hidden group mx-2">
                    <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-indigo-400 via-purple-400 to-pink-400"></div>
                    <p className="text-2xl sm:text-4xl md:text-6xl font-bold text-slate-800 leading-snug break-words drop-shadow-sm">{latestMessage.text}</p>
                    </div>
                </div>
                ) : (
                <div className="text-slate-400 text-xl font-medium flex flex-col items-center gap-4 animate-pulse"><div className="w-24 h-24 bg-slate-200 rounded-full flex items-center justify-center"><MessageSquare size={40} className="text-white" /></div>待機中...</div>
                )}
            </div>
         )}
       </main>

       <div className="bg-white border-t border-slate-100 shadow-[0_-8px_30px_rgba(0,0,0,0.04)] z-10 rounded-t-[2rem] pb-safe">
         <div className="max-w-3xl mx-auto pb-4 pt-2">
            <div className="w-12 h-1.5 bg-slate-200 rounded-full mx-auto mb-2 mt-2"></div>
            <div className="px-3 space-y-3">
              {latestMessage && (
                <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar items-center pl-1">
                   <button onClick={handleGenerateAiReplies} disabled={isGeneratingReplies || aiReplies.length > 0} className={`flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold shrink-0 transition-all shadow-sm ${aiReplies.length > 0 ? 'bg-purple-50 text-purple-400 cursor-default border border-purple-100' : 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white'}`}>{isGeneratingReplies ? <span className="animate-spin">✨</span> : <Wand2 size={14} />}{aiReplies.length > 0 ? '完了' : 'AI返信'}</button>
                   {aiReplies.map((reply, idx) => (<button key={idx} onClick={() => handleReply(reply, 'preset')} className="shrink-0 px-4 py-2 bg-white border border-purple-100 text-purple-700 rounded-xl text-xs font-bold shadow-sm whitespace-nowrap">✨ {reply}</button>))}
                </div>
              )}
              <div className="flex justify-between gap-1 overflow-x-auto pb-1 no-scrollbar">{emojis.map((emoji) => (<button key={emoji} onClick={() => handleReply(emoji, 'emoji')} className="text-3xl p-2 hover:bg-slate-50 rounded-xl transition-transform active:scale-90">{emoji}</button>))}</div>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2">{presetReplies.map((reply) => (<button key={reply} onClick={() => handleReply(reply, 'preset')} className="py-3 px-2 bg-slate-50 text-slate-600 font-bold rounded-xl border border-transparent active:scale-95 text-xs md:text-sm">{reply}</button>))}</div>
              <div className="flex gap-2 pt-1"><input type="text" value={inputText} onChange={(e) => setInputText(e.target.value)} placeholder="メッセージ..." className="flex-1 px-4 py-3 rounded-xl border-2 border-slate-100 bg-slate-50 focus:bg-white focus:border-indigo-400 outline-none transition-all text-sm" /><button onClick={() => handleReply(inputText, 'text')} disabled={!inputText.trim()} className="bg-slate-800 text-white px-4 rounded-xl font-bold disabled:opacity-30"><Send size={18} /></button></div>
            </div>
         </div>
       </div>
    </div>
  );
};

// 4. Main App Container
export default function App() {
  const [user, setUser] = useState<any>(null);
  const [role, setRole] = useState<Role>(null);
  const [isLoading, setIsLoading] = useState(true);
  const collectionName = 'live_transcription_chat_barrier_free';

  useEffect(() => {
    const initAuth = async () => {
      // 既存の認証トークンがある場合はそれを使用（プレビュー環境用）
      if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
        await signInWithCustomToken(auth, __initial_auth_token);
      } 
      // ローカル開発やデプロイ環境では、ユーザーがログイン操作をするまで待つため、自動サインインはしない
      setIsLoading(false);
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setIsLoading(false);
    });
    return () => unsubscribe();
  }, []);

  if (isLoading) {
    return <div className="h-screen flex items-center justify-center text-slate-500 bg-slate-50"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div></div>;
  }

  if (!user) {
    return <LoginScreen setUser={setUser} />;
  }

  if (!role) {
    return <RoleSelector onSelect={setRole} user={user} />;
  }

  return (
    <>
      <style>{`.no-scrollbar::-webkit-scrollbar { display: none; } .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }`}</style>
      {role === 'sender' ? <HearingScreen user={user} collectionName={collectionName} onBack={() => setRole(null)} /> : <DeafScreen user={user} collectionName={collectionName} onBack={() => setRole(null)} />}
    </>
  );
}