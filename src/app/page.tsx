"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { Play, Pause, Search, LogIn, Users, Volume2, Link as LinkIcon, Loader2, PlayCircle, Clock } from "lucide-react";
import Peer, { DataConnection } from "peerjs";

interface UserProfile {
  id: string;
  name: string;
}

interface Track {
  id: string;
  title: string;
  author: string;
  thumbnail: string;
  duration: number;
}

type PlayerEvent =
  | { type: "PLAY"; track: Track; currentTime: number }
  | { type: "PAUSE"; currentTime: number }
  | { type: "SEEK"; currentTime: number }
  | { type: "TRACK_CHANGE"; track: Track };

export default function Home() {
  const [user, setUser] = useState<UserProfile | null>(null);

  // PeerJS State
  const [peerId, setPeerId] = useState<string>("");
  const [partnerId, setPartnerId] = useState<string>("");
  const [partnerInput, setPartnerInput] = useState<string>("");
  const [connectionStatus, setConnectionStatus] = useState<"disconnected" | "connecting" | "connected">("disconnected");
  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);

  // Audio State
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isReadyToPlay, setIsReadyToPlay] = useState(false);

  // Search State
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  // Ignore incoming events temporarily if we just triggered one to avoid echo loops
  const isInternalChangeRef = useRef(false);

  useEffect(() => {
    const storedUser = localStorage.getItem("userProfile");
    if (storedUser) {
      try {
        setUser(JSON.parse(storedUser));
      } catch (e) {
        console.error("Failed to parse user profile", e);
      }
    }
  }, []);

  useEffect(() => {
    if (!user) return;

    const id = `${user.id}-${Math.random().toString(36).substring(2, 6)}`;
    const peer = new Peer(id, { debug: 2 });

    peer.on("open", (id) => {
      setPeerId(id);
      const savedPartner = localStorage.getItem("partnerId");
      if (savedPartner) {
        setPartnerInput(savedPartner);
        connectToPartner(savedPartner, peer);
      }
    });

    peer.on("connection", setupConnection);
    peer.on("error", (err) => {
      console.error("PeerJS error:", err);
      setConnectionStatus("disconnected");
    });

    peerRef.current = peer;
    return () => peer.destroy();
  }, [user]);

  const setupConnection = (conn: DataConnection) => {
    setConnectionStatus("connecting");
    conn.on("open", () => {
      setConnectionStatus("connected");
      setPartnerId(conn.peer);
      localStorage.setItem("partnerId", conn.peer);
      connRef.current = conn;
    });
    conn.on("data", (data: any) => handleIncomingEvent(data as PlayerEvent));
    conn.on("close", () => {
      setConnectionStatus("disconnected");
      connRef.current = null;
    });
    conn.on("error", () => {
      setConnectionStatus("disconnected");
      connRef.current = null;
    });
  };

  const connectToPartner = (targetId: string, peerInstance = peerRef.current) => {
    if (!peerInstance || !targetId || targetId === peerId) return;
    setupConnection(peerInstance.connect(targetId));
  };

  const disconnectPartner = () => {
    if (connRef.current) connRef.current.close();
    setConnectionStatus("disconnected");
    setPartnerId("");
    setPartnerInput("");
    localStorage.removeItem("partnerId");
  };

  const broadcastEvent = (event: PlayerEvent) => {
    if (connRef.current && connectionStatus === "connected" && !isInternalChangeRef.current) {
      connRef.current.send(event);
    }
  };

  const handleIncomingEvent = useCallback((event: PlayerEvent) => {
    isInternalChangeRef.current = true;
    switch (event.type) {
      case "PLAY":
        if (event.track.id !== currentTrack?.id) setCurrentTrack(event.track);
        if (audioRef.current) {
          if (Math.abs(audioRef.current.currentTime - event.currentTime) > 1) {
            audioRef.current.currentTime = event.currentTime;
          }
          audioRef.current.play().catch(console.error);
          setIsPlaying(true);
        }
        break;
      case "PAUSE":
        if (audioRef.current) {
          audioRef.current.pause();
          if (Math.abs(audioRef.current.currentTime - event.currentTime) > 1) {
             audioRef.current.currentTime = event.currentTime;
          }
          setIsPlaying(false);
        }
        break;
      case "SEEK":
        if (audioRef.current) audioRef.current.currentTime = event.currentTime;
        break;
      case "TRACK_CHANGE":
        setCurrentTrack(event.track);
        break;
    }
    setTimeout(() => { isInternalChangeRef.current = false; }, 500);
  }, [currentTrack]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setIsSearching(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(searchQuery)}`);
      const data = await res.json();
      if (data.results) setSearchResults(data.results);
    } catch (e) {
      console.error(e);
    }
    setIsSearching(false);
  };

  const playTrack = (track: Track) => {
    setCurrentTrack(track);
    setIsReadyToPlay(false);
    setIsPlaying(false);
    broadcastEvent({ type: "TRACK_CHANGE", track });
    // Audio element src will update, and onCanPlay will handle the actual play
  };

  const togglePlayPause = () => {
    if (!audioRef.current || !currentTrack) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
      broadcastEvent({ type: "PAUSE", currentTime: audioRef.current.currentTime });
    } else {
      audioRef.current.play().catch(console.error);
      setIsPlaying(true);
      broadcastEvent({ type: "PLAY", track: currentTrack, currentTime: audioRef.current.currentTime });
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!audioRef.current || !currentTrack) return;
    const time = Number(e.target.value);
    audioRef.current.currentTime = time;
    setCurrentTime(time);
    broadcastEvent({ type: "SEEK", currentTime: time });
  };

  const handleTimeUpdate = () => {
    if (audioRef.current && !isInternalChangeRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const handleMockLogin = () => {
    const newUser: UserProfile = {
      id: Math.random().toString(36).substring(2, 9),
      name: `User_${Math.floor(Math.random() * 1000)}`,
    };
    setUser(newUser);
    localStorage.setItem("userProfile", JSON.stringify(newUser));
  };

  if (!user) {
    return (
      <div className="flex h-screen items-center justify-center bg-zinc-950 text-white">
        <div className="flex flex-col items-center space-y-6 rounded-xl bg-zinc-900 p-10 shadow-2xl">
          <div className="rounded-full bg-green-500 p-4"><Volume2 size={48} className="text-black" /></div>
          <h1 className="text-3xl font-bold">Collab Stream</h1>
          <p className="text-zinc-400">Zero-DB, P2P Music Sync</p>
          <button onClick={handleMockLogin} className="flex items-center space-x-2 rounded-full bg-white px-6 py-3 font-semibold text-black transition-transform hover:scale-105">
            <LogIn size={20} /><span>Login with Mock Google</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-zinc-950 text-white font-sans flex-col">
      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <div className="w-80 bg-black flex flex-col p-6 border-r border-zinc-800 z-10 hidden md:flex">
          <div className="flex items-center gap-2 mb-8">
            <div className="bg-green-500 p-2 rounded-full"><Volume2 size={24} className="text-black" /></div>
            <h1 className="text-xl font-bold tracking-tight">Collab Stream</h1>
          </div>
          <div className="mb-6">
            <h2 className="text-sm font-semibold text-zinc-400 mb-2 uppercase tracking-wider flex items-center gap-2"><Users size={16} /> Couple Mode</h2>
            <div className="bg-zinc-900 rounded-lg p-4 space-y-4">
              <div>
                <p className="text-xs text-zinc-500 mb-1">Your Peer ID</p>
                <div className="flex items-center gap-2 bg-black rounded p-2 text-sm font-mono break-all">
                  {peerId ? peerId : <Loader2 size={14} className="animate-spin text-zinc-500" />}
                </div>
              </div>
              {connectionStatus === "connected" ? (
                <div className="space-y-2">
                  <p className="text-xs text-green-500 font-semibold flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500"></span> Connected</p>
                  <div className="bg-black rounded p-2 text-sm font-mono break-all text-zinc-400">{partnerId}</div>
                  <button onClick={disconnectPartner} className="w-full py-2 text-xs font-semibold bg-zinc-800 hover:bg-red-500/20 hover:text-red-400 rounded transition-colors">Disconnect</button>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-zinc-500 mb-1">Connect to Partner</p>
                  <div className="flex gap-2">
                    <input type="text" value={partnerInput} onChange={(e) => setPartnerInput(e.target.value)} placeholder="Partner ID" className="w-full bg-black text-sm rounded px-3 py-2 outline-none focus:ring-1 focus:ring-green-500" />
                    <button onClick={() => connectToPartner(partnerInput)} disabled={!partnerInput || connectionStatus === "connecting"} className="bg-white text-black p-2 rounded hover:bg-zinc-200 disabled:opacity-50"><LinkIcon size={16} /></button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Main Content */}
        <div className="flex-1 flex flex-col bg-zinc-950 overflow-hidden relative">
          <div className="p-8 flex-1 overflow-y-auto pb-32">
            <form onSubmit={handleSearch} className="mb-8 max-w-2xl">
              <div className="relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-400" size={20} />
                <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search for songs, artists, or podcasts..." className="w-full bg-zinc-900 text-white rounded-full py-4 pl-12 pr-4 outline-none focus:ring-2 focus:ring-green-500 focus:bg-zinc-800 transition-all text-lg shadow-lg" />
              </div>
            </form>

            {isSearching ? (
              <div className="flex justify-center mt-20"><Loader2 size={48} className="animate-spin text-green-500" /></div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {searchResults.map((track) => (
                  <div key={track.id} onClick={() => playTrack(track)} className="group bg-zinc-900/50 hover:bg-zinc-800 rounded-xl p-4 cursor-pointer transition-all hover:shadow-xl relative overflow-hidden flex items-center gap-4 border border-zinc-800/50">
                    <div className="relative w-20 h-20 flex-shrink-0">
                      <img src={track.thumbnail} alt={track.title} className="w-full h-full object-cover rounded-md" />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity rounded-md">
                        <PlayCircle size={32} className="text-white drop-shadow-lg" />
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-semibold text-white truncate text-base mb-1">{track.title}</h3>
                      <p className="text-zinc-400 text-sm truncate">{track.author}</p>
                      <div className="flex items-center gap-1 mt-2 text-xs text-zinc-500 font-mono"><Clock size={12}/> {formatTime(track.duration)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Audio Engine / Bottom Player */}
      {currentTrack && (
        <div className="h-24 bg-zinc-950 border-t border-zinc-900 px-6 flex items-center justify-between fixed bottom-0 w-full z-50">
          <audio
            ref={audioRef}
            src={`/api/stream?id=${currentTrack.id}`}
            onTimeUpdate={handleTimeUpdate}
            onEnded={() => setIsPlaying(false)}
            onCanPlay={() => {
              setIsReadyToPlay(true);
              // Auto-play when ready
              if (audioRef.current) {
                audioRef.current.play().catch(console.error);
                setIsPlaying(true);
                broadcastEvent({ type: "PLAY", track: currentTrack, currentTime: 0 });
              }
            }}
          />

          <div className="flex items-center w-1/3 min-w-[200px]">
            <img src={currentTrack.thumbnail} alt={currentTrack.title} className="w-14 h-14 object-cover rounded-md shadow-md" />
            <div className="ml-4 truncate">
              <h4 className="text-sm font-semibold text-white truncate hover:underline cursor-pointer">{currentTrack.title}</h4>
              <p className="text-xs text-zinc-400 truncate">{currentTrack.author}</p>
            </div>
          </div>

          <div className="flex flex-col items-center flex-1 max-w-2xl px-8">
            <div className="flex items-center gap-6 mb-2">
              <button
                onClick={togglePlayPause}
                disabled={!isReadyToPlay}
                className="w-10 h-10 flex items-center justify-center bg-white text-black rounded-full hover:scale-105 transition-transform disabled:opacity-50"
              >
                {!isReadyToPlay ? <Loader2 size={20} className="animate-spin" /> : isPlaying ? <Pause size={20} className="fill-black" /> : <Play size={20} className="fill-black ml-1" />}
              </button>
            </div>
            <div className="flex items-center w-full gap-3 text-xs text-zinc-400 font-mono">
              <span>{formatTime(currentTime)}</span>
              <input
                type="range"
                min={0}
                max={currentTrack.duration || 100}
                value={currentTime}
                onChange={handleSeek}
                className="flex-1 h-1 bg-zinc-800 rounded-full appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:rounded-full cursor-pointer hover:[&::-webkit-slider-thumb]:scale-125 transition-all"
              />
              <span>{formatTime(currentTrack.duration)}</span>
            </div>
          </div>

          <div className="w-1/3 flex justify-end items-center gap-4">
             {/* Volume could go here */}
          </div>
        </div>
      )}
    </div>
  );
}
