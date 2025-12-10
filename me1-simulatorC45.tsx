import React, { useState, useEffect, useRef } from 'react';
import { Upload, HelpCircle } from 'lucide-react';

// Configuration Constants
const CONFIG = {
  AUDIO: {
    MAX_CHANNELS: 40,
    SAMPLE_RATE: 44100,
  },
  UI: {
    ENCODER_SENSITIVITY: 0.02,
  }
};

// Utility Functions
const formatGainDb = (gain) => {
  if (gain === 0) return '-∞';
  const db = 20 * Math.log10(gain);
  return `${db > 0 ? '+' : ''}${db.toFixed(1)}dB`;
};

const formatPan = (pan) => {
  if (pan === 0.5) return 'CENTER';
  if (pan < 0.5) return `L${Math.round((0.5 - pan) * 100)}%`;
  return `R${Math.round((pan - 0.5) * 100)}%`;
};

const createFriendlyName = (filename) => {
  return filename.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' ').substring(0, 12);
};

// Audio Engine Class
class AudioEngine {
  constructor() {
    this.context = null;
    this.masterGain = null;
    this.channels = [];
    this.isPlaying = false;
    this.startTime = 0;
    this.pauseTime = 0;
  }

  async initialize() {
    this.context = new (window.AudioContext || window.webkitAudioContext)();
    this.masterGain = this.context.createGain();
    this.masterGain.connect(this.context.destination);
    this.masterGain.gain.value = 0.8;
  }

  async loadAudioFile(file, index) {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const buffer = await this.context.decodeAudioData(arrayBuffer);
      
      const channel = {
        name: createFriendlyName(file.name),
        buffer: buffer,
        source: null,
        gainNode: this.context.createGain(),
        panNode: this.context.createStereoPanner(),
        gain: 0.7,
        pan: 0.5,
        muted: false,
        solo: false,
        assigned: true
      };

      channel.gainNode.connect(channel.panNode);
      channel.panNode.connect(this.masterGain);
      channel.gainNode.gain.value = channel.gain;
      channel.panNode.pan.value = 0;

      this.channels[index] = channel;
      return channel;
    } catch (error) {
      console.error(`Failed to load ${file.name}:`, error);
      return null;
    }
  }

  play() {
    if (this.isPlaying) return;
    
    this.channels.forEach((channel, i) => {
      if (channel && channel.buffer && !channel.muted) {
        const source = this.context.createBufferSource();
        source.buffer = channel.buffer;
        source.loop = true;
        source.connect(channel.gainNode);
        
        const offset = this.pauseTime || 0;
        source.start(0, offset);
        channel.source = source;
      }
    });

    this.startTime = this.context.currentTime - (this.pauseTime || 0);
    this.isPlaying = true;
  }

  pause() {
    if (!this.isPlaying) return;
    
    this.pauseTime = this.context.currentTime - this.startTime;
    this.channels.forEach(channel => {
      if (channel && channel.source) {
        channel.source.stop();
        channel.source = null;
      }
    });
    this.isPlaying = false;
  }

  stop() {
    this.pause();
    this.pauseTime = 0;
    this.startTime = 0;
  }

  updateChannelGain(index, value) {
    const channel = this.channels[index];
    if (channel) {
      channel.gain = value;
      channel.gainNode.gain.value = value;
    }
  }

  updateChannelPan(index, value) {
    const channel = this.channels[index];
    if (channel) {
      channel.pan = value;
      channel.panNode.pan.value = (value - 0.5) * 2;
    }
  }

  updateMasterGain(value) {
    this.masterGain.gain.value = value;
  }

  toggleMute(index) {
    const channel = this.channels[index];
    if (channel) {
      channel.muted = !channel.muted;
      if (this.isPlaying) {
        if (channel.muted && channel.source) {
          channel.source.stop();
          channel.source = null;
        } else if (!channel.muted && !channel.source) {
          const source = this.context.createBufferSource();
          source.buffer = channel.buffer;
          source.loop = true;
          source.connect(channel.gainNode);
          source.start(0, this.pauseTime || 0);
          channel.source = source;
        }
      }
    }
  }

  toggleSolo(index) {
    const channel = this.channels[index];
    if (channel) {
      channel.solo = !channel.solo;
    }
  }
}

export default function ME1Simulator() {
  const [selectedChannel, setSelectedChannel] = useState(1);
  const [encoderMode, setEncoderMode] = useState('level');
  const [isPlaying, setIsPlaying] = useState(false);
  const [channels, setChannels] = useState(Array(16).fill(null));
  const [masterLevel, setMasterLevel] = useState(0.8);
  const [localMicLevel, setLocalMicLevel] = useState(0.5);
  const [soloActive, setSoloActive] = useState(false);
  const [muteActive, setMuteActive] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [instructionMessage, setInstructionMessage] = useState('');
  
  const audioEngineRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    const engine = new AudioEngine();
    engine.initialize();
    audioEngineRef.current = engine;
  }, []);

  const showInstruction = (message, duration = 3000) => {
    setInstructionMessage(message);
    setTimeout(() => setInstructionMessage(''), duration);
  };

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files);
    const engine = audioEngineRef.current;
    
    for (let i = 0; i < Math.min(files.length, 16); i++) {
      const channel = await engine.loadAudioFile(files[i], i);
      if (channel) {
        setChannels(prev => {
          const newChannels = [...prev];
          newChannels[i] = channel;
          return newChannels;
        });
      }
    }
    showInstruction('Audio files loaded successfully');
  };

  const handleKeySelect = (index) => {
    setSelectedChannel(index);
  };

  const handleEncoderRotate = (delta) => {
    const engine = audioEngineRef.current;
    
    if (encoderMode === 'level') {
      const channel = channels[selectedChannel];
      if (channel) {
        const newGain = Math.max(0, Math.min(1, channel.gain + delta * CONFIG.UI.ENCODER_SENSITIVITY));
        engine.updateChannelGain(selectedChannel, newGain);
        setChannels(prev => {
          const newChannels = [...prev];
          newChannels[selectedChannel] = { ...channel, gain: newGain };
          return newChannels;
        });
      }
    } else if (encoderMode === 'pan') {
      const channel = channels[selectedChannel];
      if (channel) {
        const newPan = Math.max(0, Math.min(1, channel.pan + delta * CONFIG.UI.ENCODER_SENSITIVITY));
        engine.updateChannelPan(selectedChannel, newPan);
        setChannels(prev => {
          const newChannels = [...prev];
          newChannels[selectedChannel] = { ...channel, pan: newPan };
          return newChannels;
        });
      }
    }
  };

  const handleEncoderClick = () => {
    setEncoderMode(prev => prev === 'level' ? 'pan' : 'level');
  };

  const handleMasterRotate = (delta) => {
    const newLevel = Math.max(0, Math.min(1, masterLevel + delta * CONFIG.UI.ENCODER_SENSITIVITY));
    setMasterLevel(newLevel);
    audioEngineRef.current.updateMasterGain(newLevel);
  };

  const handleLocalMicRotate = (delta) => {
    const newLevel = Math.max(0, Math.min(1, localMicLevel + delta * CONFIG.UI.ENCODER_SENSITIVITY));
    setLocalMicLevel(newLevel);
  };

  const handlePlayPause = () => {
    const engine = audioEngineRef.current;
    if (isPlaying) {
      engine.pause();
      setIsPlaying(false);
    } else {
      engine.play();
      setIsPlaying(true);
    }
  };

  const handleSolo = () => {
    setSoloActive(!soloActive);
    if (channels[selectedChannel]) {
      audioEngineRef.current.toggleSolo(selectedChannel);
      setChannels(prev => {
        const newChannels = [...prev];
        newChannels[selectedChannel] = { 
          ...newChannels[selectedChannel], 
          solo: !newChannels[selectedChannel].solo 
        };
        return newChannels;
      });
    }
  };

  const handleMute = () => {
    setMuteActive(!muteActive);
    if (channels[selectedChannel]) {
      audioEngineRef.current.toggleMute(selectedChannel);
      setChannels(prev => {
        const newChannels = [...prev];
        newChannels[selectedChannel] = { 
          ...newChannels[selectedChannel], 
          muted: !newChannels[selectedChannel].muted 
        };
        return newChannels;
      });
    }
  };

  const channel = channels[selectedChannel];
  const levelPercent = channel ? Math.round(channel.gain * 100) : 0;
  const panPosition = channel ? channel.pan : 0.5;

  return (
    <div className="min-h-screen bg-gray-900 p-4 flex items-center justify-center">
      {/* Control Bar */}
      <div className="absolute top-4 left-4 right-4 flex justify-between items-center z-50">
        <button
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded text-sm"
        >
          <Upload size={16} />
          Load Audio
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="audio/*"
          onChange={handleFileUpload}
          className="hidden"
        />
        
        <button
          onClick={handlePlayPause}
          className={`px-6 py-2 rounded text-sm font-semibold ${
            isPlaying ? 'bg-red-600 hover:bg-red-700' : 'bg-green-600 hover:bg-green-700'
          } text-white`}
        >
          {isPlaying ? 'PAUSE' : 'PLAY'}
        </button>

        <button
          onClick={() => setShowHelp(!showHelp)}
          className="flex items-center gap-2 bg-gray-700 hover:bg-gray-600 text-white px-4 py-2 rounded text-sm"
        >
          <HelpCircle size={16} />
          Help
        </button>
      </div>

      {/* Help Panel */}
      {showHelp && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 bg-black/95 border-2 border-yellow-600 p-4 rounded z-50 max-w-xl">
          <h3 className="text-yellow-500 font-bold mb-2 text-sm">ME-1 QUICK START</h3>
          <div className="text-gray-300 text-xs space-y-1">
            <p>• Load audio, click channels 1-16 to select</p>
            <p>• Scroll Level/Pan encoder to adjust • Click to toggle mode</p>
            <p>• SOLO = isolate channel • MUTE = silence channel</p>
          </div>
        </div>
      )}

      {/* Instruction Banner */}
      {instructionMessage && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 bg-yellow-600 text-black px-4 py-1 rounded font-semibold z-40 text-sm">
          {instructionMessage}
        </div>
      )}

      {/* ME-1 Hardware Unit */}
      <div className="bg-black rounded-2xl shadow-2xl border-8 border-gray-900 p-6" style={{ maxWidth: '1100px', width: '100%' }}>
        
        {/* Top Row: Knobs and Display */}
        <div className="flex items-start justify-between mb-6">
          
          {/* Local Mic Knob */}
          <div className="flex flex-col items-center" style={{ width: '140px' }}>
            <div className="text-white text-xs font-bold mb-2">Local Mic</div>
            <div
              className="w-20 h-20 rounded-full bg-gray-900 border-4 border-gray-700 shadow-inner cursor-pointer hover:border-gray-600 relative flex-shrink-0"
              onWheel={(e) => {
                e.preventDefault();
                handleLocalMicRotate(e.deltaY > 0 ? -1 : 1);
              }}
            >
              <div 
                className="absolute top-1 left-1/2 w-1 h-6 bg-gray-400 rounded-full"
                style={{ 
                  transform: `translateX(-50%) rotate(${(localMicLevel - 0.5) * 270}deg)`,
                  transformOrigin: 'center 75%'
                }}
              />
            </div>
          </div>

          {/* Center Display Area */}
          <div className="flex flex-col items-center flex-1 px-4">
            <div className="text-white font-bold text-lg mb-1 tracking-widest">ALLEN&HEATH</div>
            <div className="bg-gray-800 border-2 border-gray-700 rounded px-2 py-0.5 mb-2 inline-block">
              <div className="text-white text-xs font-bold">ME 1</div>
            </div>
            
            {/* OLED Display */}
            <div className="bg-black rounded border-4 border-gray-700 w-full p-4" style={{ height: '140px' }}>
              <div className="relative h-full">
                {/* Large Channel Number */}
                <div className="absolute top-0 left-2">
                  <div className="text-yellow-500 font-bold leading-none" style={{ fontSize: '60px', fontFamily: 'monospace' }}>
                    {selectedChannel + 1}
                  </div>
                </div>

                {/* Pan Bar */}
                {encoderMode === 'pan' && (
                  <div className="absolute bottom-0 left-2 right-20">
                    <div className="text-yellow-500 text-xs mb-1 font-mono">Pan</div>
                    <div className="border-2 border-yellow-500 h-6 relative">
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="w-px h-full bg-yellow-500/30" />
                      </div>
                      <div 
                        className="absolute top-0 bottom-0 bg-yellow-500"
                        style={{ 
                          left: panPosition < 0.5 ? `${panPosition * 100}%` : '50%',
                          right: panPosition > 0.5 ? `${(1 - panPosition) * 100}%` : '50%',
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Level Bar */}
                {encoderMode === 'level' && (
                  <div className="absolute bottom-0 left-2 right-20">
                    <div className="text-yellow-500 text-xs mb-1 font-mono">Level</div>
                    <div className="border-2 border-yellow-500 h-6 relative">
                      <div 
                        className="absolute left-0 top-0 bottom-0 bg-yellow-500"
                        style={{ width: `${levelPercent}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Vertical Peak Meter */}
                <div className="absolute top-0 right-2 flex flex-col items-end">
                  <div className="text-yellow-500 text-xs font-mono mb-1">Pkt</div>
                  <div className="w-5 h-24 border-2 border-yellow-500 relative">
                    <div 
                      className="absolute bottom-0 left-0 right-0 bg-yellow-500"
                      style={{ height: `${levelPercent}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Master Level Knob */}
          <div className="flex flex-col items-center" style={{ width: '140px' }}>
            <div className="text-white text-xs font-bold mb-2">Master Level</div>
            <div
              className="w-20 h-20 rounded-full bg-gray-900 border-4 border-gray-700 shadow-inner cursor-pointer hover:border-gray-600 relative flex-shrink-0"
              onWheel={(e) => {
                e.preventDefault();
                handleMasterRotate(e.deltaY > 0 ? -1 : 1);
              }}
            >
              <div 
                className="absolute top-1 left-1/2 w-1 h-6 bg-gray-400 rounded-full"
                style={{ 
                  transform: `translateX(-50%) rotate(${(masterLevel - 0.5) * 270}deg)`,
                  transformOrigin: 'center 75%'
                }}
              />
            </div>
          </div>
        </div>

        {/* Middle Control Row */}
        <div className="flex items-center justify-between mb-6">
          
          {/* Left Controls */}
          <div className="flex flex-col items-center gap-2" style={{ width: '140px' }}>
            <button className="w-16 h-8 bg-gray-200 text-gray-800 rounded text-xs font-bold hover:bg-gray-300">
              Shift
            </button>
            <div className="text-gray-500 text-xs leading-none">Store Preset</div>
            <button className="w-16 h-8 bg-gray-200 text-gray-800 rounded text-xs font-bold hover:bg-gray-300">
              Recall
            </button>
          </div>

          {/* Center Buttons */}
          <div className="flex items-end gap-3 flex-1 justify-center">
            <div className="flex flex-col items-center">
              <div className="text-gray-500 text-xs mb-1">Menu</div>
              <button className="w-16 h-10 bg-gray-300 text-gray-800 rounded text-xs font-bold hover:bg-gray-400">
                Group
              </button>
            </div>
            <button 
              onClick={handleSolo}
              className={`w-16 h-10 rounded text-xs font-bold transition ${
                soloActive ? 'bg-yellow-500 text-black shadow-lg shadow-yellow-500/50' : 'bg-yellow-600/30 text-yellow-200 hover:bg-yellow-600/50'
              }`}
            >
              Solo
            </button>
            <div className="flex flex-col items-center">
              <div className="text-gray-500 text-xs mb-1">Standby</div>
              <button 
                onClick={handleMute}
                className={`w-16 h-10 rounded text-xs font-bold transition ${
                  muteActive ? 'bg-red-500 text-white shadow-lg shadow-red-500/50' : 'bg-red-600/30 text-red-200 hover:bg-red-600/50'
                }`}
              >
                Mute
              </button>
            </div>
          </div>

          {/* Right Controls with Encoder */}
          <div className="flex flex-col items-center" style={{ width: '140px' }}>
            <div className="flex items-center gap-1 mb-2">
              <div className="text-gray-500 text-xs">Exit Menu</div>
              <button className="w-14 h-7 bg-gray-200 text-gray-800 rounded text-xs font-bold hover:bg-gray-300">
                Master
              </button>
            </div>
            <div className="text-gray-500 text-xs mb-2">Trim All</div>
            <div
              className="w-28 h-28 rounded-full bg-gray-900 border-8 border-gray-700 shadow-inner cursor-pointer hover:border-gray-600 relative flex-shrink-0"
              onClick={handleEncoderClick}
              onWheel={(e) => {
                e.preventDefault();
                handleEncoderRotate(e.deltaY > 0 ? -1 : 1);
              }}
            >
              <div 
                className="absolute top-2 left-1/2 w-1.5 h-8 bg-gray-400 rounded-full"
                style={{ 
                  transform: `translateX(-50%) rotate(${(channel?.gain || 0.5) * 270 - 135}deg)`,
                  transformOrigin: 'center 85%'
                }}
              />
            </div>
            <div className="text-white text-xs font-bold mt-2 text-center leading-tight">
              Level/Pan <span className="text-gray-400">(push)</span>
            </div>
          </div>
        </div>

        {/* Channel Buttons */}
        <div className="space-y-3">
          {/* Top Row: 1-8 */}
          <div className="flex justify-center gap-2">
            {[0, 1, 2, 3, 4, 5, 6, 7].map(i => (
              <button
                key={i}
                onClick={() => handleKeySelect(i)}
                className={`w-20 h-11 rounded text-base font-bold transition ${
                  selectedChannel === i
                    ? 'bg-yellow-500 text-black shadow-lg shadow-yellow-500/50'
                    : channels[i]
                    ? 'bg-gray-200 text-gray-800 hover:bg-gray-300'
                    : 'bg-gray-700 text-gray-500'
                }`}
              >
                {i + 1}
              </button>
            ))}
          </div>

          {/* Large Display Area */}
          <div className="border-2 border-gray-700 rounded h-16 flex items-center justify-center">
            <div className="text-gray-600 text-xs font-mono">
              {channel ? channel.name.toUpperCase() : 'NO CHANNEL ASSIGNED'}
            </div>
          </div>

          {/* Bottom Row: 9-16 */}
          <div className="flex justify-center gap-2">
            {[8, 9, 10, 11, 12, 13, 14, 15].map(i => (
              <button
                key={i}
                onClick={() => handleKeySelect(i)}
                className={`w-20 h-11 rounded text-base font-bold transition ${
                  selectedChannel === i
                    ? 'bg-yellow-500 text-black shadow-lg shadow-yellow-500/50'
                    : channels[i]
                    ? 'bg-gray-200 text-gray-800 hover:bg-gray-300'
                    : 'bg-gray-700 text-gray-500'
                }`}
              >
                {i + 1}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}