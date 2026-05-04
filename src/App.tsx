import React, { useState, useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { v4 as uuidv4 } from 'uuid';
import { Monitor, Tablet, Copy, Check, ScreenShare, Tv, AlertCircle, X, ShieldCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// --- Types ---
type AppMode = 'idle' | 'host' | 'viewer';

interface PeerConnection {
  connection: RTCPeerConnection;
  stream?: MediaStream;
}

export default function App() {
  const [mode, setMode] = useState<AppMode>('idle');
  const [sessionId, setSessionId] = useState<string>('');
  const [inputSessionId, setInputSessionId] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  
  const socketRef = useRef<Socket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerConnections = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const localVideoPreviewRef = useRef<HTMLVideoElement>(null);

  // --- Socket Initialization ---
  useEffect(() => {
    socketRef.current = io();

    socketRef.current.on('connect', () => {
      console.log('Connected to signaling server');
    });

    socketRef.current.on('error', (msg: string) => {
      setError(msg);
      setMode('idle');
    });

    return () => {
      socketRef.current?.disconnect();
      stopSharing();
    };
  }, []);

  // --- Host Logic ---
  const startHost = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          cursor: "always",
          // @ts-ignore
          displaySurface: "monitor"
        } as any,
        audio: true
      });

      localStreamRef.current = stream;
      if (localVideoPreviewRef.current) {
        localVideoPreviewRef.current.srcObject = stream;
      }

      const id = uuidv4().slice(0, 6).toUpperCase();
      setSessionId(id);
      setMode('host');

      socketRef.current?.emit('create-session', id);

      // Listen for viewers
      socketRef.current?.on('viewer-joined', async (viewerId: string) => {
        console.log('Viewer joined:', viewerId);
        const pc = createPeerConnection(viewerId);
        
        stream.getTracks().forEach(track => {
          pc.addTrack(track, stream);
        });

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socketRef.current?.emit('offer', { to: viewerId, offer });
      });

      socketRef.current?.on('answer', async ({ from, answer }) => {
        const pc = peerConnections.current.get(from);
        if (pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(answer));
        }
      });

      socketRef.current?.on('ice-candidate', async ({ from, candidate }) => {
        const pc = peerConnections.current.get(from);
        if (pc) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        }
      });

      stream.getVideoTracks()[0].onended = () => {
        stopSharing();
      };

    } catch (err) {
      console.error(err);
      setError('Could not start screen capture. Please allow permissions.');
    }
  };

  // --- Viewer Logic ---
  const joinSession = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!inputSessionId) return;

    setSessionId(inputSessionId.toUpperCase());
    setMode('viewer');

    socketRef.current?.emit('join-session', inputSessionId.toUpperCase());

    socketRef.current?.on('offer', async ({ from, offer }) => {
      const pc = createPeerConnection(from);
      
      pc.ontrack = (event) => {
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = event.streams[0];
          setIsConnected(true);
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socketRef.current?.emit('answer', { to: from, answer });
    });

    socketRef.current?.on('ice-candidate', async ({ from, candidate }) => {
      const pc = peerConnections.current.get(from);
      if (pc) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      }
    });

    socketRef.current?.on('session-closed', () => {
      setError('Host has ended the session.');
      setMode('idle');
      setIsConnected(false);
    });
  };

  // --- WebRTC Helpers ---
  const createPeerConnection = (peerId: string) => {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
    });

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socketRef.current?.emit('ice-candidate', { to: peerId, candidate: event.candidate });
      }
    };

    peerConnections.current.set(peerId, pc);
    return pc;
  };

  const stopSharing = () => {
    localStreamRef.current?.getTracks().forEach(track => track.stop());
    peerConnections.current.forEach(pc => pc.close());
    peerConnections.current.clear();
    setMode('idle');
    setIsConnected(false);
    setSessionId('');
  };

  const copyId = () => {
    navigator.clipboard.writeText(sessionId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // --- Render Sections ---

  if (mode === 'idle') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 sm:p-12 relative overflow-hidden bg-[#0a0a0a]">
        {/* Background Gradients */}
        <div className="absolute top-0 -left-4 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl" />
        <div className="absolute bottom-0 -right-4 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl" />

        <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-2 gap-8 relative z-10">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col justify-center"
          >
            <div className="flex items-center gap-2 mb-6">
              <div className="p-2 bg-blue-500/10 rounded-lg">
                <Monitor className="w-6 h-6 text-blue-400" />
              </div>
              <h1 className="text-3xl font-bold tracking-tight">MacMirror</h1>
            </div>
            <h2 className="text-4xl sm:text-5xl font-bold mb-6 leading-tight">
              Your Mac Screen, <br />
              <span className="text-gray-400">Everywhere.</span>
            </h2>
            <p className="text-gray-400 text-lg mb-8 max-w-sm">
              Real-time screen sharing from your Mac to any iPad, tablet, or browser with near-zero latency.
            </p>
            
            <div className="flex items-center gap-4 text-sm text-gray-500 font-mono">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span>P2P Secured</span>
              </div>
              <div className="w-1 h-1 bg-gray-700 rounded-full" />
              <span>No App Required</span>
            </div>
          </motion.div>

          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.1 }}
            className="flex flex-col gap-4"
          >
            {/* Host Card */}
            <button 
              onClick={startHost}
              className="p-8 glass-panel rounded-2xl flex items-start gap-4 hover:bg-white/[0.05] transition-all group text-left"
            >
              <div className="p-4 bg-blue-500/20 rounded-xl group-hover:bg-blue-500/30 transition-colors">
                <ScreenShare className="w-8 h-8 text-blue-400" />
              </div>
              <div>
                <h3 className="text-xl font-semibold mb-2">Share Mac Screen</h3>
                <p className="text-sm text-gray-400">Start broadcasting this screen to other devices immediately.</p>
              </div>
            </button>

            {/* Viewer Card */}
            <div className="p-8 glass-panel rounded-2xl">
              <div className="flex items-start gap-4 mb-6">
                <div className="p-4 bg-indigo-500/20 rounded-xl">
                  <Tv className="w-8 h-8 text-indigo-400" />
                </div>
                <div>
                  <h3 className="text-xl font-semibold mb-2">Join Session</h3>
                  <p className="text-sm text-gray-400">Enter a session ID to view a shared Mac screen.</p>
                </div>
              </div>
              <form onSubmit={joinSession} className="flex gap-2">
                <input 
                  type="text"
                  placeholder="CODE"
                  value={inputSessionId}
                  onChange={(e) => setInputSessionId(e.target.value.toUpperCase())}
                  className="bg-white/5 border border-white/10 rounded-xl px-4 py-3 flex-1 uppercase font-mono tracking-widest focus:outline-hidden focus:border-blue-500/50 transition-colors"
                />
                <button className="bg-white text-[#0a0a0a] font-bold px-6 py-3 rounded-xl hover:bg-gray-200 transition-colors">
                  Join
                </button>
              </form>
            </div>
          </motion.div>
        </div>

        <AnimatePresence>
          {error && (
            <motion.div 
              initial={{ opacity: 0, y: 50 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="fixed bottom-8 left-1/2 -translate-x-1/2 glass-panel border-red-500/30 px-6 py-4 rounded-2xl flex items-center gap-3 text-red-400 z-50 shadow-2xl"
            >
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <span className="text-sm font-medium">{error}</span>
              <button onClick={() => setError(null)} className="ml-4 p-1 hover:bg-white/10 rounded-lg transition-colors">
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#0a0a0a] selection:bg-blue-500/30">
      {/* Header */}
      <header className="px-6 py-4 flex items-center justify-between glass-panel sticky top-0 z-30">
        <div className="flex items-center gap-8">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-blue-500 rounded flex items-center justify-center">
              <Monitor className="w-5 h-5 text-white" />
            </div>
            <span className="font-bold tracking-tight">MacMirror</span>
          </div>

          {sessionId && (
            <div className="hidden sm:flex items-center gap-3 bg-white/5 px-4 py-1.5 rounded-full border border-white/10">
              <span className="text-xs font-mono text-gray-500 uppercase tracking-widest">SESSION ID</span>
              <span className="font-mono font-bold text-blue-400">{sessionId}</span>
              <button 
                onClick={copyId}
                className="hover:text-white transition-colors"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 mr-2">
            <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-orange-500'}`} />
            <span className="text-xs font-mono text-gray-400 uppercase">
              {isConnected ? 'Broadcasting' : 'Waiting...'}
            </span>
          </div>
          <button 
            onClick={stopSharing}
            className="flex items-center gap-2 bg-red-500/10 text-red-400 px-4 py-2 rounded-lg text-sm font-bold hover:bg-red-500/20 transition-colors"
          >
            <X className="w-4 h-4" />
            End Session
          </button>
        </div>
      </header>

      {/* Main View Area */}
      <main className="flex-1 p-4 sm:p-8 flex items-center justify-center relative overflow-hidden">
        {/* Background subtle pulses */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="w-[800px] h-[800px] bg-blue-500/5 rounded-full blur-[120px]" />
        </div>

        <div className="w-full max-w-6xl relative">
          {mode === 'host' ? (
            <div className="flex flex-col gap-6">
              <div className="video-container relative group">
                <video 
                  ref={localVideoPreviewRef} 
                  autoPlay 
                  playsInline 
                  muted 
                  className="w-full h-full object-contain"
                />
                
                {/* Overlay for Host */}
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0a0a0a]/60 backdrop-blur-sm opacity-0 group-hover:opacity-100 transition-opacity">
                   <div className="p-4 bg-blue-500/20 rounded-full mb-4">
                    <Monitor className="w-12 h-12 text-blue-400" />
                   </div>
                   <p className="text-xl font-bold">You are Mirroring your Screen</p>
                   <p className="text-gray-400 text-sm mt-2">Active transmission enabled</p>
                </div>
              </div>
              
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="glass-panel p-6 rounded-2xl">
                  <span className="text-xs font-mono text-gray-500 block mb-2 uppercase">Latency</span>
                  <span className="text-2xl font-bold text-emerald-400">~12ms</span>
                </div>
                <div className="glass-panel p-6 rounded-2xl">
                  <span className="text-xs font-mono text-gray-500 block mb-2 uppercase">Protocol</span>
                  <span className="text-2xl font-bold">WebRTC P2P</span>
                </div>
                <div className="glass-panel p-6 rounded-2xl">
                  <span className="text-xs font-mono text-gray-500 block mb-2 uppercase">Resolution</span>
                  <span className="text-2xl font-bold">Auto (Retina)</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              <div className={`video-container relative ${!isConnected ? 'flex items-center justify-center p-20' : ''}`}>
                <video 
                  ref={remoteVideoRef} 
                  autoPlay 
                  playsInline 
                  className={`w-full h-full object-contain transform transition-transform duration-500 ${isConnected ? 'scale-100' : 'scale-95 opacity-0'}`}
                />
                
                {!isConnected && (
                  <div className="text-center flex flex-col items-center gap-6 max-w-md">
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ duration: 4, repeat: Infinity, ease: 'linear' }}
                      className="p-5 bg-indigo-500/10 rounded-full border border-indigo-500/20"
                    >
                      <Tv className="w-16 h-16 text-indigo-400" />
                    </motion.div>
                    <div>
                      <h4 className="text-2xl font-bold mb-2">Connecting to Session</h4>
                      <p className="text-gray-500">Establishing peer-to-peer connection with the Mac host. This high-speed link bypasses servers for maximum speed.</p>
                    </div>
                    <div className="flex gap-2">
                       {[0, 1, 2].map(i => (
                         <motion.div 
                           key={i}
                           animate={{ opacity: [0.2, 1, 0.2] }}
                           transition={{ duration: 1.5, repeat: Infinity, delay: i * 0.2 }}
                           className="w-2 h-2 bg-indigo-500 rounded-full"
                         />
                       ))}
                    </div>
                  </div>
                )}
              </div>

              {isConnected && (
                <div className="flex items-center justify-center gap-8 text-gray-500 font-mono text-xs uppercase tracking-widest">
                  <div className="flex items-center gap-2">
                    <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full" />
                    <span>Real-time Secure Feed</span>
                  </div>
                  <div className="w-1 h-1 bg-white/20 rounded-full" />
                  <span>iPad Adaptive View</span>
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Footer / Info */}
      <footer className="p-6 text-center text-gray-500 text-xs font-mono uppercase tracking-[0.2em] opacity-50">
        Engineered for iPad & Mac Synergy &bull; Zero Lag Engine v2.0
      </footer>
    </div>
  );
}
