import React, { useEffect, useRef, useState } from 'react';
import { MatchSettings, TeamMode } from '../game/soloMatch';
import { PublicMultiRoomView } from '../server/multiRooms';
import { MatchSettingsPanel } from './MatchSettingsPanel';

interface MultiModalProps {
  connected: boolean;
  clientId: string | null;
  room: PublicMultiRoomView | null;
  errorMsg: string | null;
  onClearError: () => void;
  onCreateRoom: (name: string) => void;
  onJoinRoom: (name: string, code: string) => void;
  onLeaveRoom: () => void;
  onSwitchTeam: (team: 'left' | 'right') => void;
  onSetTeamMode: (mode: TeamMode) => void;
  onUpdateConfig: (settings: MatchSettings, seaMode: 'water' | 'lava') => void;
  onSendChat: (text: string) => void;
  onStartMatch: () => void;
  onClose: () => void;
}

const NAME_STORAGE_KEY = 'arenadium_player_name_v1';

function loadInitialName(): string {
  try {
    const saved = window.localStorage.getItem(NAME_STORAGE_KEY);
    if (saved) return saved.slice(0, 16);
  } catch {
    // Ignore storage unavailability
  }
  return 'Player';
}

export const MultiModal: React.FC<MultiModalProps> = ({
  connected,
  clientId,
  room,
  errorMsg,
  onClearError,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSwitchTeam,
  onSetTeamMode,
  onUpdateConfig,
  onSendChat,
  onStartMatch,
  onClose,
}) => {
  const [playerName, setPlayerName] = useState<string>(loadInitialName);
  const [joinCode, setJoinCode] = useState<string>('');
  const [chatInput, setChatInput] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(NAME_STORAGE_KEY, playerName);
    } catch {
      // Ignore
    }
  }, [playerName]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [room?.chat.length]);

  const isHost = Boolean(room && clientId && room.hostClientId === clientId);
  const leftPlayers = room ? room.players.filter((p) => p.team === 'left') : [];
  const rightPlayers = room ? room.players.filter((p) => p.team === 'right') : [];
  const cap = room?.teamMode === '2v2' ? 2 : 1;
  const isReadyToStart = Boolean(
    room && leftPlayers.length === cap && rightPlayers.length === cap,
  );
  const myPlayer = room?.players.find((p) => p.clientId === clientId) ?? null;

  const handleCopyCode = () => {
    if (!room) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(room.code).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    onSendChat(trimmed);
    setChatInput('');
  };

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center p-2.5 pointer-events-auto"
      style={{ backgroundColor: 'rgba(2, 6, 23, 0.8)' }}
      onClick={() => {
        if (!room) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Multi Lobby"
        data-testid="multi-modal"
        className="flex flex-col md:flex-row items-stretch gap-2.5 max-w-[96%] max-h-[92%]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Main Entry / Room Lobby Card */}
        <div
          className={`${
            room ? 'w-[376px] max-w-full' : 'w-[300px] max-w-full'
          } rounded-2xl border border-slate-700 p-3 shadow-2xl flex flex-col overflow-hidden`}
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.96)' }}
        >
          <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="font-display text-sm font-bold text-white truncate">
                {room ? 'Room Lobby' : 'Multiplayer'}
              </h2>
              {room && (
                <button
                  type="button"
                  data-testid="room-code-badge"
                  onClick={handleCopyCode}
                  title="Copy room code"
                  className="px-2 py-0.5 rounded-lg bg-indigo-500/20 border border-indigo-400/50 font-mono-num text-xs font-bold text-indigo-200 hover:bg-indigo-500/30 cursor-pointer shrink-0"
                >
                  {room.code} {copied ? '✓' : '⧉'}
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label="Close Multi Window"
              onClick={() => {
                if (room) onLeaveRoom();
                onClose();
              }}
              className="w-7 h-7 rounded-lg text-slate-300 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            >
              ✕
            </button>
          </div>

          {errorMsg && (
            <div
              data-testid="multi-error-banner"
              className="mb-2.5 px-2.5 py-1.5 rounded-lg border border-rose-500/50 bg-rose-950/50 text-rose-200 text-xs flex items-center justify-between gap-2 shrink-0"
            >
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={onClearError}
                className="text-rose-300 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {!room ? (
            <div className="flex flex-col gap-3">
              <div>
                <label
                  htmlFor="multi-name-input"
                  className="block text-[11px] text-slate-300 font-medium mb-1"
                >
                  Player Name
                </label>
                <input
                  id="multi-name-input"
                  data-testid="multi-name-input"
                  type="text"
                  maxLength={16}
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Your Name"
                  className="w-full px-3 py-2 rounded-xl border border-slate-700 bg-slate-950 text-white text-xs focus:outline-none focus:border-sky-400"
                />
              </div>

              <button
                type="button"
                data-testid="multi-create-room-btn"
                disabled={!connected}
                onClick={() => onCreateRoom(playerName)}
                className="w-full py-2.5 px-4 rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-50 text-slate-950 font-display text-sm font-bold cursor-pointer"
              >
                {connected ? 'Create Room' : 'Connecting to Server...'}
              </button>

              <div className="flex items-center gap-2 text-[10px] text-slate-500">
                <div className="h-px flex-1 bg-slate-800" />
                <span>or Join with Code</span>
                <div className="h-px flex-1 bg-slate-800" />
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  data-testid="multi-code-input"
                  maxLength={8}
                  value={joinCode}
                  onChange={(e) =>
                    setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                  }
                  placeholder="ROOM CODE"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-700 bg-slate-950 text-white font-mono-num text-xs uppercase tracking-wider focus:outline-none focus:border-indigo-400"
                />
                <button
                  type="button"
                  data-testid="multi-join-room-btn"
                  disabled={!connected || joinCode.trim().length < 4}
                  onClick={() => onJoinRoom(playerName, joinCode)}
                  className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white font-display text-xs font-bold cursor-pointer"
                >
                  Join
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5 min-h-0 flex-1 overflow-hidden">
              {/* 1v1 / 2v2 Selector */}
              <div className="flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] text-slate-400 font-medium">
                  Team Mode ({room.players.length}/{cap * 2})
                </span>
                <div className="flex gap-1">
                  {(['1v1', '2v2'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={!isHost}
                      data-testid={`multi-mode-${m}`}
                      onClick={() => onSetTeamMode(m)}
                      className={`px-2.5 py-1 rounded-lg border font-mono-num text-xs font-bold ${
                        room.teamMode === m
                          ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                          : 'border-slate-700 bg-slate-900 text-slate-400'
                      } ${isHost ? 'cursor-pointer hover:text-white' : 'cursor-default opacity-80'}`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {/* Red & Blue Teams */}
              <div className="grid grid-cols-2 gap-2 shrink-0">
                <div className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-2">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] font-bold text-rose-300">
                      Red ({leftPlayers.length}/{cap})
                    </span>
                    {myPlayer?.team !== 'left' && leftPlayers.length < cap && (
                      <button
                        type="button"
                        data-testid="switch-left-btn"
                        onClick={() => onSwitchTeam('left')}
                        className="text-[10px] text-rose-200 underline cursor-pointer"
                      >
                        Switch
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col gap-1">
                    {Array.from({ length: cap }).map((_, idx) => {
                      const p = leftPlayers[idx];
                      return (
                        <div
                          key={`l-${idx}`}
                          className="px-2 py-1 rounded bg-slate-950/60 text-[11px] truncate text-slate-100"
                        >
                          {p
                            ? `${p.name}${p.clientId === clientId ? ' (You)' : ''}`
                            : 'Empty Slot'}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-sky-500/40 bg-sky-950/20 p-2">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] font-bold text-sky-300">
                      Blue ({rightPlayers.length}/{cap})
                    </span>
                    {myPlayer?.team !== 'right' && rightPlayers.length < cap && (
                      <button
                        type="button"
                        data-testid="switch-right-btn"
                        onClick={() => onSwitchTeam('right')}
                        className="text-[10px] text-sky-200 underline cursor-pointer"
                      >
                        Switch
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col gap-1">
                    {Array.from({ length: cap }).map((_, idx) => {
                      const p = rightPlayers[idx];
                      return (
                        <div
                          key={`r-${idx}`}
                          className="px-2 py-1 rounded bg-slate-950/60 text-[11px] truncate text-slate-100"
                        >
                          {p
                            ? `${p.name}${p.clientId === clientId ? ' (You)' : ''}`
                            : 'Empty Slot'}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Lobby Chat */}
              <div className="flex-1 min-h-[110px] max-h-[170px] rounded-xl border border-slate-800 bg-slate-950/75 flex flex-col overflow-hidden">
                <div
                  data-testid="lobby-chat-list"
                  className="flex-1 overflow-y-auto p-2 flex flex-col gap-1 text-[11px]"
                >
                  {room.chat.length === 0 ? (
                    <div className="text-slate-500 italic">
                      Lobby chat ready...
                    </div>
                  ) : (
                    room.chat.map((msg) => (
                      <div key={msg.id} className="leading-snug break-words">
                        <span
                          className={`font-bold ${
                            msg.team === 'left' ? 'text-rose-300' : 'text-sky-300'
                          }`}
                        >
                          {msg.senderName}:
                        </span>{' '}
                        <span className="text-slate-200">{msg.text}</span>
                      </div>
                    ))
                  )}
                  <div ref={chatEndRef} />
                </div>
                <form
                  onSubmit={handleChatSubmit}
                  className="flex border-t border-slate-800 bg-slate-900/70"
                >
                  <input
                    type="text"
                    data-testid="lobby-chat-input"
                    maxLength={160}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Type a message..."
                    className="flex-1 px-2.5 py-1.5 bg-transparent text-xs text-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    data-testid="lobby-chat-send-btn"
                    className="px-3 py-1.5 text-xs font-bold text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    Send
                  </button>
                </form>
              </div>

              {/* Lobby Actions */}
              <div className="flex items-center gap-2 pt-1 shrink-0">
                <button
                  type="button"
                  data-testid="multi-leave-room-btn"
                  onClick={onLeaveRoom}
                  className="px-3 py-2 rounded-xl border border-slate-700 text-slate-300 hover:text-white text-xs font-semibold cursor-pointer"
                >
                  Leave
                </button>
                {isHost ? (
                  <button
                    type="button"
                    data-testid="multi-start-match-btn"
                    disabled={!isReadyToStart}
                    onClick={onStartMatch}
                    className="flex-1 py-2 px-4 rounded-xl bg-emerald-400 hover:bg-emerald-300 disabled:bg-slate-800 disabled:text-slate-400 text-slate-950 font-display text-xs font-bold cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isReadyToStart
                      ? 'Start Match'
                      : `Waiting for ${cap * 2} Players (${room.players.length}/${cap * 2})`}
                  </button>
                ) : (
                  <div className="flex-1 text-center text-[11px] text-slate-300">
                    Waiting for host to start...
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Side Panel: Room Match Settings */}
        {room && (
          <div
            data-testid="multi-side-settings"
            className="w-[220px] max-w-full rounded-2xl border border-slate-700 p-3 shadow-2xl flex flex-col justify-between overflow-y-auto"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.96)' }}
          >
            <div>
              <h3 className="font-display text-xs font-bold text-white border-b border-slate-800 pb-1.5 mb-2">
                Room Rules {isHost ? '' : '(Read-Only)'}
              </h3>
              <MatchSettingsPanel
                settings={room.settings}
                readOnly={!isHost}
                seaMode={room.seaMode}
                onToggleSeaMode={
                  isHost
                    ? () =>
                        onUpdateConfig(
                          room.settings,
                          room.seaMode === 'water' ? 'lava' : 'water',
                        )
                    : undefined
                }
                onChange={(nextSettings) => onUpdateConfig(nextSettings, room.seaMode)}
              />
            </div>

            <div className="mt-3 pt-2 border-t border-slate-800 text-[10.5px] text-slate-400 leading-snug">
              {room.teamMode === '2v2'
                ? 'In 2v2 mode, each player drafts 1 card per round.'
                : 'In 1v1 mode, each player drafts 2 cards per round.'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
