/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { GoogleGenAI, Modality } from "@google/genai";
import { Phone, PhoneOff, Mic, MicOff, Volume2, Languages, Loader2, Clock, History, CloudAlert, MapPin, Trash2, VolumeX, Wifi, WifiOff, Bell, Square } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// --- Types ---
type Language = 'en-US' | 'hi-IN' | 'kn-IN';

interface LanguageConfig {
  name: string;
  native: string;
  code: Language;
}

interface HistoryItem {
  id: string;
  timestamp: string;
  query: string;
  response: string;
  lang: Language;
}

interface WeatherData {
  temp: number;
  condition: string;
  alert?: string;
}

interface AppAlert {
  id: string;
  type: 'info' | 'warning' | 'error' | 'success';
  message: string;
}

const LANGUAGES: LanguageConfig[] = [
  { name: 'English', native: 'English', code: 'en-US' },
  { name: 'Hindi', native: 'हिन्दी', code: 'hi-IN' },
  { name: 'Kannada', native: 'ಕನ್ನಡ', code: 'kn-IN' },
];

// Mock Offline Knowledge Base
const OFFLINE_KNOWLEDGE: Record<string, string> = {
  'pest': 'Neem oil is a natural pesticide. Mix 2 tsp with 1 liter water and spray on leaves.',
  'water': 'Check soil moisture 2 inches deep. If dry, water early morning or late evening.',
  'fertilizer': 'Use organic compost or vermicompost to improve soil health naturally.',
  'weather': 'Check the weather dashboard for latest local alerts.',
};

// --- App Component ---
export default function App() {
  const [isCalling, setIsCalling] = useState(false);
  const [status, setStatus] = useState<'idle' | 'calling' | 'listening' | 'processing' | 'speaking'>('idle');
  const [transcript, setTranscript] = useState('');
  const [aiResponse, setAiResponse] = useState('');
  const [selectedLang, setSelectedLang] = useState<Language>('en-US');
  const [callDuration, setCallDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [callHistory, setCallHistory] = useState<HistoryItem[]>([]);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [locationName, setLocationName] = useState<string>('Unknown Location');
  const [showHistory, setShowHistory] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [alerts, setAlerts] = useState<AppAlert[]>([]);

  const recognitionRef = useRef<any>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const synthRef = useRef<SpeechSynthesis | null>(null);

  // Load persisted data
  useEffect(() => {
    const savedHistory = localStorage.getItem('kisan_call_history');
    if (savedHistory) setCallHistory(JSON.parse(savedHistory));

    const savedWeather = localStorage.getItem('kisan_call_weather');
    if (savedWeather) setWeather(JSON.parse(savedWeather));

    const savedLocation = localStorage.getItem('kisan_call_location');
    if (savedLocation) setLocationName(savedLocation);
  }, []);

  // Persist data
  useEffect(() => {
    localStorage.setItem('kisan_call_history', JSON.stringify(callHistory));
  }, [callHistory]);

  useEffect(() => {
    if (weather) localStorage.setItem('kisan_call_weather', JSON.stringify(weather));
  }, [weather]);

  useEffect(() => {
    localStorage.setItem('kisan_call_location', locationName);
  }, [locationName]);

  const addAlert = (type: AppAlert['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    setAlerts(prev => [...prev, { id, type, message }]);
    setTimeout(() => {
      setAlerts(prev => prev.filter(a => a.id !== id));
    }, 5000);
  };

  // Handle Online/Offline Status
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      addAlert('info', 'Back online. AI features restored.');
    };
    const handleOffline = () => {
      setIsOnline(false);
      addAlert('warning', 'Offline mode: Basic pest control advice is available. For advanced issues, connect to the internet.');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Initial check
    if (!navigator.onLine) {
      setIsOnline(false);
      // We don't call addAlert here immediately to avoid double alerts on mount
      // but we can show the specific offline message
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Periodic Offline Tips
  useEffect(() => {
    if (isOnline) return;

    const offlineTips = [
      'Offline mode: Basic pest control advice is available. For advanced issues, connect to the internet.',
      'Tip: Regular crop rotation helps maintain soil health even without real-time data.',
      'Tip: Use organic mulch to retain soil moisture during dry periods.',
      'Tip: Inspect crops daily for early signs of pest infestation.',
      'Tip: Deep plowing before sowing can help control soil-borne pests.'
    ];

    // Show first tip immediately if we just went offline
    addAlert('info', offlineTips[0]);

    const interval = setInterval(() => {
      const randomTip = offlineTips[Math.floor(Math.random() * offlineTips.length)];
      addAlert('info', randomTip);
    }, 30000); // Every 30 seconds

    return () => clearInterval(interval);
  }, [isOnline]);

  // Initialize Speech Recognition and Data
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition && !recognitionRef.current) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onresult = (event: any) => {
        const text = event.results[0][0].transcript;
        setTranscript(text);
        handleAiQueryRef.current(text);
      };

      recognition.onerror = (event: any) => {
        console.error('Speech recognition error:', event.error);
        setStatus('calling');
      };

      recognition.onend = () => {
        // We handle status transition in toggleMic and handleAiQuery
        // But if it ends unexpectedly, ensure we aren't stuck in 'listening'
        setStatus(prev => prev === 'listening' ? 'calling' : prev);
      };
      
      recognitionRef.current = recognition;
    }
    
    if (!synthRef.current) {
      synthRef.current = window.speechSynthesis;
    }

    fetchLocationAndWeather();

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (synthRef.current) synthRef.current.cancel();
    };
  }, []); // Empty dependency array to run only once

  const fetchLocationAndWeather = () => {
    if (!isOnline) return; // Don't fetch if offline

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          // Mock weather based on location
          const newWeather = {
            temp: 28,
            condition: 'Sunny',
            alert: 'High heat expected. Ensure proper irrigation for paddy crops.'
          };
          setWeather(newWeather);
          setLocationName('Bengaluru Region');
          addAlert('success', 'Location and weather updated.');
        },
        (error) => {
          console.error('Geolocation error:', error);
          setWeather({
            temp: 30,
            condition: 'Partly Cloudy',
            alert: 'Scattered rainfall expected in the next 48 hours.'
          });
          setLocationName('Karnataka');
        }
      );
    }
  };

  // Call Timer
  useEffect(() => {
    if (isCalling) {
      timerRef.current = setInterval(() => {
        setCallDuration((prev) => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
      setCallDuration(0);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isCalling]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const startCall = () => {
    setIsCalling(true);
    setStatus('calling');
    setTranscript('');
    setAiResponse('');
    setIsMuted(false);
    
    const greeting = {
      'en-US': `Welcome to KisanCall AI. I see you are in ${locationName}. ${!isOnline ? 'I am currently in offline mode.' : ''} How can I help you today?`,
      'hi-IN': `किसानकॉल एआई में आपका स्वागत है। मैं देख रहा हूँ कि आप ${locationName} में हैं। ${!isOnline ? 'मैं अभी ऑफ़लाइन मोड में हूँ।' : ''} आज मैं आपकी क्या मदद कर सकता हूँ?`,
      'kn-IN': `ಕಿಸಾನ್‌ಕಾಲ್ ಎಐಗೆ ಸುಸ್ವಾಗತ. ನೀವು ${locationName} ನಲ್ಲಿದ್ದೀರಿ ಎಂದು ನಾನು ನೋಡುತ್ತಿದ್ದೇನೆ. ${!isOnline ? 'ನಾನು ಪ್ರಸ್ತುತ ಆಫ್‌ಲೈನ್ ಮೋಡ್‌ನಲ್ಲಿದ್ದೇನೆ.' : ''} ಇಂದು ನಾನು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಬಹುದು?`
    }[selectedLang];
    
    speak(greeting);
  };

  const endCall = () => {
    setIsCalling(false);
    setStatus('idle');
    if (recognitionRef.current) recognitionRef.current.stop();
    if (synthRef.current) synthRef.current.cancel();
  };

  const toggleMic = () => {
    if (isMuted) return;
    
    if (status === 'listening') {
      recognitionRef.current?.stop();
      setStatus('calling');
    } else {
      if (synthRef.current) synthRef.current.cancel();
      setTranscript('');
      setAiResponse('');
      setStatus('listening');
      recognitionRef.current.lang = selectedLang;
      recognitionRef.current?.start();
    }
  };

  const toggleMute = () => {
    setIsMuted(!isMuted);
    if (!isMuted && status === 'listening') {
      recognitionRef.current?.stop();
      setStatus('calling');
    }
  };

  const speak = (text: string) => {
    if (!synthRef.current) return;
    synthRef.current.cancel();
    
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = selectedLang;
    utterance.onstart = () => setStatus('speaking');
    utterance.onend = () => setStatus('calling');
    
    setAiResponse(text);
    synthRef.current.speak(utterance);
  };

  const handleAiQuery = async (query: string) => {
    setStatus('processing');

    // Offline Fallback
    if (!isOnline) {
      setTimeout(() => {
        const lowerQuery = query.toLowerCase();
        let response = "I'm currently offline. For common issues like pests or water, I can provide basic advice. Please try again when you have internet.";
        
        for (const [key, val] of Object.entries(OFFLINE_KNOWLEDGE)) {
          if (lowerQuery.includes(key)) {
            response = val;
            break;
          }
        }
        
        saveToHistory(query, response);
        speak(response);
      }, 1000);
      return;
    }

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
      const model = ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: query,
        config: {
          systemInstruction: `You are KisanCall AI, a helpful agricultural expert for farmers. 
          Respond in the language requested: ${selectedLang}. 
          Location Context: ${locationName}. Current Weather: ${weather?.condition}, ${weather?.temp}°C.
          Provide concise, practical advice. If the query is about pests, crops, weather, or fertilizers, give specific solutions relevant to ${locationName}. 
          Keep responses short (under 50 words).`,
        },
      });

      const response = await model;
      const text = response.text || "I'm sorry, I couldn't process that. Please try again.";
      saveToHistory(query, text);
      speak(text);
    } catch (error) {
      console.error('AI Error:', error);
      speak("I'm having trouble connecting to the expert system. Please try again later.");
    }
  };

  const saveToHistory = (query: string, response: string) => {
    const newHistoryItem: HistoryItem = {
      id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: new Date().toLocaleTimeString(),
      query,
      response,
      lang: selectedLang
    };
    setCallHistory(prev => [newHistoryItem, ...prev].slice(0, 10));
  };

  const clearHistory = () => {
    setCallHistory([]);
  };

  const handleAiQueryRef = useRef(handleAiQuery);
  useEffect(() => {
    handleAiQueryRef.current = handleAiQuery;
  }, [handleAiQuery]);

  return (
    <div className="min-h-screen bg-[#FDFCF8] flex flex-col items-center justify-center p-4 font-sans text-[#2D3436]">
      {/* Alerts Overlay */}
      <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 w-full max-w-[300px]">
        <AnimatePresence>
          {alerts.map((alert) => (
            <motion.div
              key={alert.id}
              initial={{ opacity: 0, x: 50 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 50 }}
              className={`p-4 rounded-2xl shadow-lg border flex items-start gap-3 ${
                alert.type === 'warning' ? 'bg-[#FFF3B0] border-[#E09F3E] text-[#7B5E20]' :
                alert.type === 'error' ? 'bg-[#FFD6D6] border-[#D90429] text-[#D90429]' :
                alert.type === 'success' ? 'bg-[#D8F3DC] border-[#2D6A4F] text-[#2D6A4F]' :
                'bg-white border-[#EDF2F4] text-[#2D3436]'
              }`}
            >
              <Bell className="w-5 h-5 shrink-0 mt-0.5" />
              <p className="text-xs font-bold">{alert.message}</p>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Header */}
      <div className="mb-6 text-center">
        <h1 className="text-4xl font-bold text-[#2D6A4F] tracking-tight flex items-center justify-center gap-2 font-display">
          <Phone className="w-8 h-8 fill-[#2D6A4F]" />
          KisanCall AI
        </h1>
        <div className="flex items-center justify-center gap-2 mt-1">
          <p className="text-[#52796F] font-medium italic">Your Voice-First Farming Assistant</p>
          <div className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${isOnline ? 'bg-[#D8F3DC] text-[#2D6A4F]' : 'bg-[#FFD6D6] text-[#D90429]'}`}>
            {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            {isOnline ? 'Online' : 'Offline'}
          </div>
        </div>
      </div>

      {/* Weather & Location Info */}
      <div className="w-full max-w-md mb-4 flex gap-3">
        <div className="flex-1 bg-white p-3 rounded-2xl shadow-sm border border-[#E9EDC9] flex items-center gap-3">
          <div className="bg-[#D8F3DC] p-2 rounded-xl text-[#2D6A4F]">
            <MapPin className="w-4 h-4" />
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-[#95A5A6]">Location</p>
            <p className="text-xs font-bold text-[#2D6A4F]">{locationName}</p>
          </div>
        </div>
        <div className="flex-1 bg-white p-3 rounded-2xl shadow-sm border border-[#E9EDC9] flex items-center gap-3">
          <div className="bg-[#FFF3B0] p-2 rounded-xl text-[#E09F3E]">
            <CloudAlert className="w-4 h-4" />
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-[#95A5A6]">Weather</p>
            <p className="text-xs font-bold text-[#E09F3E]">{weather?.temp}°C • {weather?.condition}</p>
          </div>
        </div>
      </div>

      {/* Weather Alert Banner */}
      {weather?.alert && (
        <motion.div 
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md mb-4 bg-[#FFF3B0] border border-[#E09F3E] p-3 rounded-2xl flex items-start gap-3"
        >
          <CloudAlert className="w-5 h-5 text-[#E09F3E] shrink-0 mt-0.5" />
          <p className="text-xs text-[#7B5E20] font-medium leading-tight">
            <span className="font-bold uppercase mr-1">Alert:</span> {weather.alert}
          </p>
        </motion.div>
      )}

      {/* Main Card */}
      <motion.div 
        layout
        className="w-full max-w-md bg-white rounded-[2.5rem] shadow-2xl overflow-hidden border border-[#E9EDC9] relative"
      >
        <div className="p-6 flex flex-col items-center">
          
          {/* Status Indicator */}
          <div className="mb-4 flex flex-col items-center">
            <AnimatePresence mode="wait">
              {isCalling ? (
                <motion.div 
                  key="calling-ui"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="flex flex-col items-center"
                >
                  <div className="flex items-center gap-2 text-[#2D6A4F] font-mono text-sm mb-4 bg-[#D8F3DC] px-4 py-1 rounded-full">
                    <Clock className="w-4 h-4" />
                    {formatTime(callDuration)}
                  </div>
                  
                  <div className="relative mb-6">
                    <motion.div 
                      animate={{ scale: [1, 1.1, 1] }}
                      transition={{ repeat: Infinity, duration: 2 }}
                      className={`w-28 h-28 rounded-full flex items-center justify-center ${
                        isMuted ? 'bg-[#95A5A6]' :
                        status === 'listening' ? 'bg-[#FF4D4D]' : 
                        status === 'processing' ? 'bg-[#FFD166]' : 
                        status === 'speaking' ? 'bg-[#06D6A0]' : 'bg-[#2D6A4F]'
                      } text-white shadow-lg transition-colors duration-300`}
                    >
                      {isMuted ? <VolumeX className="w-10 h-10" /> :
                       status === 'listening' ? <Mic className="w-10 h-10" /> : 
                       status === 'processing' ? <Loader2 className="w-10 h-10 animate-spin" /> :
                       status === 'speaking' ? <Volume2 className="w-10 h-10" /> :
                       <Phone className="w-10 h-10" />}
                    </motion.div>
                    
                    {!isMuted && (status === 'listening' || status === 'speaking') && (
                      <motion.div 
                        animate={{ scale: [1, 1.4], opacity: [0.5, 0] }}
                        transition={{ repeat: Infinity, duration: 1.5 }}
                        className="absolute inset-0 border-4 border-current rounded-full"
                      />
                    )}
                  </div>

                  <h2 className="text-xl font-bold capitalize mb-1">
                    {isMuted ? 'Muted' :
                     status === 'idle' ? 'Ready' : 
                     status === 'calling' ? 'Connected' : 
                     status === 'listening' ? 'Listening...' : 
                     status === 'processing' ? 'Thinking...' : 'Speaking...'}
                  </h2>
                </motion.div>
              ) : (
                <motion.div 
                  key="idle-ui"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="text-center py-8"
                >
                  <div className="w-20 h-20 bg-[#F0F4F1] rounded-full flex items-center justify-center mx-auto mb-4">
                    <Phone className="w-8 h-8 text-[#2D6A4F] opacity-30" />
                  </div>
                  <p className="text-[#52796F] max-w-[200px] text-sm">Select language and start the call to get help.</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Transcript/Response Display */}
          <div className="w-full min-h-[100px] bg-[#F8F9FA] rounded-2xl p-4 mb-6 border border-[#EDF2F4] flex flex-col gap-2 overflow-y-auto max-h-[150px]">
            {transcript && (
              <div className="flex gap-2">
                <span className="text-[10px] font-bold uppercase text-[#95A5A6] mt-1 shrink-0">You:</span>
                <p className="text-sm text-[#2C3E50] font-medium">{transcript}</p>
              </div>
            )}
            {aiResponse && (
              <div className="flex gap-2">
                <span className="text-[10px] font-bold uppercase text-[#2D6A4F] mt-1 shrink-0">AI:</span>
                <p className="text-sm text-[#2D6A4F] italic">{aiResponse}</p>
              </div>
            )}
            {!transcript && !aiResponse && (
              <p className="text-xs text-[#BDC3C7] text-center mt-6 italic">No active conversation</p>
            )}
          </div>

          {/* Controls */}
          <div className="w-full flex flex-col gap-3">
            {!isCalling ? (
              <>
                <div className="flex justify-center gap-2 mb-1">
                  {LANGUAGES.map((lang) => (
                    <button
                      key={lang.code}
                      onClick={() => setSelectedLang(lang.code)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                        selectedLang === lang.code 
                        ? 'bg-[#2D6A4F] text-white shadow-md' 
                        : 'bg-white text-[#2D6A4F] border border-[#2D6A4F] hover:bg-[#F0F4F1]'
                      }`}
                    >
                      {lang.native}
                    </button>
                  ))}
                </div>
                <button 
                  onClick={startCall}
                  className="w-full py-4 bg-[#2D6A4F] text-white rounded-2xl font-bold text-lg shadow-xl hover:bg-[#1B4332] transition-all flex items-center justify-center gap-3 active:scale-95"
                >
                  <Phone className="w-5 h-5 fill-white" />
                  Start Call
                </button>
                <button 
                  onClick={() => setShowHistory(!showHistory)}
                  className="w-full py-2 text-[#52796F] text-xs font-bold flex items-center justify-center gap-2 hover:bg-[#F0F4F1] rounded-xl transition-all"
                >
                  <History className="w-4 h-4" />
                  {showHistory ? 'Hide History' : 'Show History'}
                </button>
              </>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                <button 
                  onClick={status === 'speaking' ? () => { if (synthRef.current) synthRef.current.cancel(); setStatus('calling'); } : toggleMic}
                  disabled={status === 'processing' || isMuted}
                  className={`py-3 rounded-2xl font-bold flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                    status === 'listening' 
                    ? 'bg-[#FF4D4D] text-white shadow-inner' 
                    : status === 'speaking'
                    ? 'bg-orange-100 text-orange-600 border border-orange-200'
                    : 'bg-[#F8F9FA] text-[#2D3436] border border-[#DDE2E5] hover:bg-[#E9ECEF]'
                  } disabled:opacity-50`}
                >
                  {status === 'listening' || status === 'speaking' ? <Square className="w-5 h-5 fill-current" /> : <Mic className="w-5 h-5" />}
                  <span className="text-[10px]">{status === 'listening' || status === 'speaking' ? 'Stop' : 'Speak'}</span>
                </button>
                <button 
                  onClick={toggleMute}
                  className={`py-3 rounded-2xl font-bold flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                    isMuted 
                    ? 'bg-[#95A5A6] text-white shadow-inner' 
                    : 'bg-[#F8F9FA] text-[#2D3436] border border-[#DDE2E5] hover:bg-[#E9ECEF]'
                  }`}
                >
                  {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                  <span className="text-[10px]">{isMuted ? 'Unmute' : 'Mute'}</span>
                </button>
                <button 
                  onClick={endCall}
                  className="py-3 bg-[#D90429] text-white rounded-2xl font-bold flex flex-col items-center justify-center gap-1 shadow-lg hover:bg-[#B90422] transition-all active:scale-95"
                >
                  <PhoneOff className="w-5 h-5" />
                  <span className="text-[10px]">End</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* History Section */}
        <AnimatePresence>
          {showHistory && !isCalling && (
            <motion.div 
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="bg-[#F8F9FA] border-t border-[#EDF2F4] overflow-hidden"
            >
              <div className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-bold uppercase text-[#95A5A6] flex items-center gap-2">
                    <History className="w-3 h-3" />
                    Recent Interactions
                  </h3>
                  {callHistory.length > 0 && (
                    <button onClick={clearHistory} className="text-[10px] text-[#D90429] font-bold flex items-center gap-1">
                      <Trash2 className="w-3 h-3" /> Clear
                    </button>
                  )}
                </div>
                <div className="flex flex-col gap-3 max-h-[200px] overflow-y-auto pr-2">
                  {callHistory.length > 0 ? callHistory.map((item) => (
                    <div key={item.id} className="bg-white p-3 rounded-xl border border-[#EDF2F4] shadow-sm">
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-[8px] font-bold text-[#BDC3C7]">{item.timestamp}</span>
                        <span className="text-[8px] font-bold px-1.5 py-0.5 bg-[#F0F4F1] text-[#2D6A4F] rounded">{item.lang.split('-')[0]}</span>
                      </div>
                      <p className="text-[11px] font-bold text-[#2C3E50] mb-1">Q: {item.query}</p>
                      <p className="text-[11px] text-[#2D6A4F] italic">A: {item.response}</p>
                    </div>
                  )) : (
                    <p className="text-center py-4 text-xs text-[#BDC3C7] italic">No history yet</p>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Footer Info */}
        <div className="bg-[#F8F9FA] p-3 text-center border-t border-[#EDF2F4]">
          <p className="text-[10px] text-[#95A5A6] uppercase tracking-widest font-bold">
            Powered by Gemini AI • Multilingual Support
          </p>
        </div>
      </motion.div>

      {/* Instructions */}
      <div className="mt-8 max-w-md text-center">
        <div className="inline-flex items-center gap-2 bg-[#D8F3DC] text-[#2D6A4F] px-3 py-1 rounded-full text-xs font-bold mb-4">
          <Languages className="w-3 h-3" />
          Supports English, Hindi, and Kannada
        </div>
        <p className="text-sm text-[#52796F] leading-relaxed">
          KisanCall AI works even without internet. Access local knowledge and your history anytime.
        </p>
      </div>
    </div>
  );
}
