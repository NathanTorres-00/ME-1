import React, { useState, useEffect, useRef } from 'react';
import { Upload, HelpCircle } from 'lucide-react';

// Configuration Constants
const CONFIG = {
  AUDIO: {
    MAX_CHANNELS: 40,
    SAMPLE_RATE: 44100,
    MIN_DB: -60,
    MAX_DB: 0,
  },
  UI: {
    ENCODER_SENSITIVITY: 0.02,
    TOUCH_SENSITIVITY_COARSE: 0.003,
    TOUCH_SENSITIVITY_FINE: 0.001,
    VELOCITY_THRESHOLD: 50,
  }
};

// Utility Functions
const dbToGain = (db) => {
  if (db <= CONFIG.AUDIO.MIN_DB) return 0;
  return Math.pow(10, db / 20);
};

const gainToDb = (gain) => {
  if (gain === 0) return CONFIG.AUDIO.MIN_DB;
  return 20 * Math.log10(gain);
};

const normalizedToDb = (normalized) => {
  return CONFIG.AUDIO.MIN_DB + (CONFIG.AUDIO.MAX_DB - CONFIG.AUDIO.MIN_DB) * normalized;
};

const dbToNormalized = (db) => {
  return (db - CONFIG.AUDIO.MIN_DB) / (CONFIG.AUDIO.MAX_DB - CONFIG.AUDIO.MIN_DB);
};

const formatDb = (db) => {
  if (db <= CONFIG.AUDIO.MIN_DB) return '-∞';
  return `${db >= 0 ? '+' : ''}${db.toFixed(1)}`;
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
    this.localMicGain = null;
    this.localMicStream = null;
    this.localMicSource = null;
  }

  async initialize() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        throw new Error('Web Audio API is not supported in this browser');
      }

      this.context = new AudioContextClass();
      this.masterGain = this.context.createGain();
      this.masterGain.connect(this.context.destination);
      this.masterGain.gain.value = dbToGain(-6);

      // Create local mic gain node (not connected by default)
      this.localMicGain = this.context.createGain();
      this.localMicGain.gain.value = dbToGain(-20);

      // Resume context if it's suspended (required by some browsers)
      if (this.context.state === 'suspended') {
        await this.context.resume();
      }

      return true;
    } catch (error) {
      console.error('Failed to initialize audio engine:', error);
      throw error;
    }
  }

  async enableLocalMic() {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Microphone access not supported');
      }

      // Request microphone access
      this.localMicStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.localMicSource = this.context.createMediaStreamSource(this.localMicStream);

      // Connect mic to gain node and then to master
      this.localMicSource.connect(this.localMicGain);
      this.localMicGain.connect(this.masterGain);

      return true;
    } catch (error) {
      console.error('Failed to enable local mic:', error);
      throw error;
    }
  }

  disableLocalMic() {
    if (this.localMicSource) {
      this.localMicSource.disconnect();
      this.localMicSource = null;
    }

    if (this.localMicStream) {
      this.localMicStream.getTracks().forEach(track => track.stop());
      this.localMicStream = null;
    }

    if (this.localMicGain) {
      this.localMicGain.disconnect();
    }
  }

  updateLocalMicDb(db) {
    if (this.localMicGain) {
      this.localMicGain.gain.value = dbToGain(db);
    }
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
        db: -12,
        pan: 0.5,
        muted: false,
        solo: false,
        assigned: true
      };

      channel.gainNode.connect(channel.panNode);
      channel.panNode.connect(this.masterGain);
      channel.gainNode.gain.value = dbToGain(channel.db);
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

    // Check if any channels have solo enabled
    const hasSolo = this.channels.some(ch => ch && ch.solo);

    this.channels.forEach((channel, i) => {
      if (channel && channel.buffer) {
        // Determine if this channel should play
        const shouldPlay = !channel.muted && (!hasSolo || channel.solo);

        if (shouldPlay) {
          const source = this.context.createBufferSource();
          source.buffer = channel.buffer;
          source.loop = true;
          source.connect(channel.gainNode);

          const offset = this.pauseTime || 0;
          source.start(0, offset);
          channel.source = source;
        }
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
        try {
          channel.source.stop();
        } catch (e) {
          // Source may have already been stopped
        }
        channel.source.disconnect();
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

  updateChannelDb(index, db) {
    const channel = this.channels[index];
    if (channel) {
      channel.db = db;
      channel.gainNode.gain.value = dbToGain(db);
    }
  }

  updateChannelPan(index, value) {
    const channel = this.channels[index];
    if (channel) {
      channel.pan = value;
      channel.panNode.pan.value = (value - 0.5) * 2;
    }
  }

  updateMasterDb(db) {
    this.masterGain.gain.value = dbToGain(db);
  }

  toggleMute(index) {
    const channel = this.channels[index];
    if (channel) {
      channel.muted = !channel.muted;
      if (this.isPlaying) {
        if (channel.muted && channel.source) {
          try {
            channel.source.stop();
          } catch (e) {
            // Source may have already been stopped
          }
          channel.source.disconnect();
          channel.source = null;
        } else if (!channel.muted && !channel.source) {
          // Check if solo logic should prevent playback
          const hasSolo = this.channels.some(ch => ch && ch.solo);
          const shouldPlay = !hasSolo || channel.solo;

          if (shouldPlay) {
            const source = this.context.createBufferSource();
            source.buffer = channel.buffer;
            source.loop = true;
            source.connect(channel.gainNode);
            // Use current playback position, not pauseTime
            const currentOffset = this.context.currentTime - this.startTime;
            source.start(0, currentOffset);
            channel.source = source;
          }
        }
      }
    }
  }

  toggleSolo(index) {
    const channel = this.channels[index];
    if (channel) {
      channel.solo = !channel.solo;

      // If currently playing, update which channels should be heard
      if (this.isPlaying) {
        const hasSolo = this.channels.some(ch => ch && ch.solo);
        const currentOffset = this.context.currentTime - this.startTime;

        this.channels.forEach((ch, i) => {
          if (ch && ch.buffer) {
            const shouldPlay = !ch.muted && (!hasSolo || ch.solo);

            // Stop if should not play
            if (!shouldPlay && ch.source) {
              try {
                ch.source.stop();
              } catch (e) {
                // Source may have already been stopped
              }
              ch.source.disconnect();
              ch.source = null;
            }
            // Start if should play and not already playing
            else if (shouldPlay && !ch.source) {
              const source = this.context.createBufferSource();
              source.buffer = ch.buffer;
              source.loop = true;
              source.connect(ch.gainNode);
              source.start(0, currentOffset);
              ch.source = source;
            }
          }
        });
      }
    }
  }

  cleanup() {
    // Stop all playback
    this.pause();

    // Disable local mic
    this.disableLocalMic();

    // Disconnect and clean up all channels
    this.channels.forEach(channel => {
      if (channel) {
        if (channel.gainNode) {
          channel.gainNode.disconnect();
        }
        if (channel.panNode) {
          channel.panNode.disconnect();
        }
      }
    });

    // Disconnect master gain
    if (this.masterGain) {
      this.masterGain.disconnect();
    }

    // Close audio context
    if (this.context && this.context.state !== 'closed') {
      this.context.close();
    }
  }
}

// Rotary Knob Component
function RotaryKnob({ value, onChange, label, size = 80, showValue = true, valueFormat = 'db' }) {
  const [isDragging, setIsDragging] = useState(false);
  const [startY, setStartY] = useState(0);
  const [lastY, setLastY] = useState(0);
  const [startValue, setStartValue] = useState(0);
  const [velocity, setVelocity] = useState(0);
  const [dragDistance, setDragDistance] = useState(0);
  const lastTimeRef = useRef(Date.now());

  const handleStart = (clientY, e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    setIsDragging(true);
    setStartY(clientY);
    setLastY(clientY);
    setStartValue(value);
    setDragDistance(0);
    lastTimeRef.current = Date.now();
  };

  const handleMove = useRef((clientY) => {
    const now = Date.now();
    const deltaTime = now - lastTimeRef.current;
    const deltaY = lastY - clientY;

    const currentVelocity = deltaTime > 0 ? Math.abs(deltaY / deltaTime * 1000) : 0;
    setVelocity(currentVelocity);

    const sensitivity = currentVelocity < CONFIG.UI.VELOCITY_THRESHOLD
      ? CONFIG.UI.TOUCH_SENSITIVITY_FINE
      : CONFIG.UI.TOUCH_SENSITIVITY_COARSE;

    const totalDelta = startY - clientY;
    const totalDistance = Math.abs(totalDelta);
    setDragDistance(totalDistance);

    const newValue = Math.max(0, Math.min(1, startValue + totalDelta * sensitivity));
    onChange(newValue);

    setLastY(clientY);
    lastTimeRef.current = now;
  });

  const handleEnd = useRef(() => {
    setIsDragging(false);
    setVelocity(0);
  });

  // Global mouse event listeners for smoother dragging
  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e) => {
      e.preventDefault();
      handleMove.current(e.clientY);
    };

    const handleMouseUp = (e) => {
      e.preventDefault();
      handleEnd.current();
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  // Update refs when values change
  useEffect(() => {
    handleMove.current = (clientY) => {
      const now = Date.now();
      const deltaTime = now - lastTimeRef.current;
      const deltaY = lastY - clientY;

      const currentVelocity = deltaTime > 0 ? Math.abs(deltaY / deltaTime * 1000) : 0;
      setVelocity(currentVelocity);

      const sensitivity = currentVelocity < CONFIG.UI.VELOCITY_THRESHOLD
        ? CONFIG.UI.TOUCH_SENSITIVITY_FINE
        : CONFIG.UI.TOUCH_SENSITIVITY_COARSE;

      const totalDelta = startY - clientY;
      const totalDistance = Math.abs(totalDelta);
      setDragDistance(totalDistance);

      const newValue = Math.max(0, Math.min(1, startValue + totalDelta * sensitivity));
      onChange(newValue);

      setLastY(clientY);
      lastTimeRef.current = now;
    };
  }, [startY, lastY, startValue, onChange]);

  useEffect(() => {
    handleEnd.current = () => {
      setIsDragging(false);
      setVelocity(0);
    };
  }, []);

  const db = normalizedToDb(value);
  const rotation = (value - 0.5) * 270;
  const displayValue = valueFormat === 'db' ? formatDb(db) : `${Math.round(value * 100)}%`;

  return (
    <div className="flex flex-col items-center">
      {label && <div className="text-white text-xs font-bold mb-2">{label}</div>}
      <div className="relative">
        <div
          className={`rounded-full bg-gray-900 border-4 shadow-inner cursor-pointer relative flex-shrink-0 transition-all duration-200 ${
            isDragging
              ? 'border-blue-500 scale-105 shadow-lg shadow-blue-500/50'
              : 'border-gray-700 hover:border-gray-600'
          }`}
          style={{ width: size, height: size }}
          onMouseDown={(e) => handleStart(e.clientY, e)}
          onTouchStart={(e) => {
            e.preventDefault();
            handleStart(e.touches[0].clientY, e);
          }}
          onTouchMove={(e) => {
            e.preventDefault();
            handleMove.current(e.touches[0].clientY);
          }}
          onTouchEnd={(e) => {
            e.preventDefault();
            handleEnd.current();
          }}
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY > 0 ? -0.02 : 0.02;
            const newValue = Math.max(0, Math.min(1, value + delta));
            onChange(newValue);
          }}
        >
          <div
            className="absolute left-1/2 w-1 bg-gray-400 rounded-full transition-transform duration-150 ease-out"
            style={{
              top: size * 0.1,
              transform: `translateX(-50%) rotate(${rotation}deg)`,
              transformOrigin: `center ${size * 0.4}px`,
              height: size * 0.35
            }}
          />
          {isDragging && (
            <div className="absolute inset-0 rounded-full bg-blue-500/20 animate-pulse" />
          )}
          <svg className="absolute inset-0 pointer-events-none" style={{ width: size, height: size }}>
            <circle
              cx={size / 2}
              cy={size / 2}
              r={size / 2 - 6}
              fill="none"
              stroke="rgba(59, 130, 246, 0.3)"
              strokeWidth="3"
              strokeDasharray={`${value * 270 * (size / 2 - 6) * Math.PI / 180} ${1000}`}
              strokeDashoffset={-135 * (size / 2 - 6) * Math.PI / 180}
              transform={`rotate(-135 ${size / 2} ${size / 2})`}
            />
          </svg>
        </div>
        {showValue && (
          <div className="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap">
            <div className={`text-xs font-bold transition-colors ${
              isDragging ? 'text-blue-400' : 'text-gray-400'
            }`}>
              {displayValue}
            </div>
          </div>
        )}
        {isDragging && (
          <div className="absolute -top-6 left-1/2 -translate-x-1/2">
            <div className="text-xs text-blue-400 font-bold">
              {velocity < CONFIG.UI.VELOCITY_THRESHOLD ? 'FINE' : 'COARSE'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Main Encoder Component with Fixed Responsiveness
function MainEncoder({ channel, mode, onChange, onClick, isPressed }) {
  const [isDragging, setIsDragging] = useState(false);
  const [startY, setStartY] = useState(0);
  const [lastY, setLastY] = useState(0);
  const [startValue, setStartValue] = useState(0);
  const [velocity, setVelocity] = useState(0);
  const [dragDistance, setDragDistance] = useState(0);
  const lastTimeRef = useRef(Date.now());

  const handleStart = (clientY, e) => {
    e.preventDefault();
    e.stopPropagation();

    setIsDragging(true);
    setStartY(clientY);
    setLastY(clientY);
    setDragDistance(0);
    lastTimeRef.current = Date.now();

    // Store the actual starting value
    if (mode === 'level' && channel) {
      setStartValue(dbToNormalized(channel.db));
    } else if (mode === 'pan' && channel) {
      setStartValue(channel.pan);
    }
  };

  const handleMove = (clientY) => {
    if (!isDragging) return;

    const now = Date.now();
    const deltaTime = now - lastTimeRef.current;
    const deltaY = lastY - clientY;

    const currentVelocity = deltaTime > 0 ? Math.abs(deltaY / deltaTime * 1000) : 0;
    setVelocity(currentVelocity);

    const sensitivity = currentVelocity < CONFIG.UI.VELOCITY_THRESHOLD
      ? CONFIG.UI.TOUCH_SENSITIVITY_FINE
      : CONFIG.UI.TOUCH_SENSITIVITY_COARSE;

    // Calculate new value from starting position
    const totalDelta = (startY - clientY) * sensitivity;
    const newValue = Math.max(0, Math.min(1, startValue + totalDelta));

    // Track total drag distance
    const totalDistance = Math.abs(startY - clientY);
    setDragDistance(totalDistance);

    // Pass the absolute new value
    onChange(newValue);

    setLastY(clientY);
    lastTimeRef.current = now;
  };

  const handleEnd = () => {
    setIsDragging(false);
    setVelocity(0);
  };

  const getValue = () => {
    if (!channel) return 0.5;
    if (mode === 'level') return dbToNormalized(channel.db);
    if (mode === 'pan') return channel.pan;
    return 0.5;
  };

  const getDisplayValue = () => {
    if (!channel) return '--';
    if (mode === 'level') return formatDb(channel.db);
    if (mode === 'pan') return formatPan(channel.pan);
    return '--';
  };

  const value = getValue();
  const rotation = (value - 0.5) * 270;

  return (
    <div className="flex flex-col items-center relative">
      {isDragging && (
        <div className="absolute -top-8 left-1/2 -translate-x-1/2 z-10">
          <div className="bg-blue-600 text-white text-xs font-bold px-3 py-1 rounded shadow-lg">
            {velocity < CONFIG.UI.VELOCITY_THRESHOLD ? 'FINE' : 'COARSE'}
          </div>
        </div>
      )}
      
      <div
        className={`w-28 h-28 rounded-full bg-gray-900 border-8 shadow-inner cursor-pointer relative flex-shrink-0 transition-all duration-200 ${
          isPressed 
            ? 'border-blue-500 scale-95 shadow-2xl shadow-blue-500/50' 
            : isDragging
            ? 'border-blue-500 scale-105 shadow-lg shadow-blue-500/50'
            : 'border-gray-700 hover:border-gray-600 hover:scale-105'
        }`}
        onMouseDown={(e) => handleStart(e.clientY, e)}
        onMouseMove={(e) => handleMove(e.clientY)}
        onMouseUp={handleEnd}
        onMouseLeave={handleEnd}
        onTouchStart={(e) => {
          e.preventDefault();
          handleStart(e.touches[0].clientY, e);
        }}
        onTouchMove={(e) => {
          e.preventDefault();
          handleMove(e.touches[0].clientY);
        }}
        onTouchEnd={handleEnd}
        onClick={(e) => {
          // Only treat as click if drag distance is minimal (less than 5 pixels)
          if (dragDistance < 5) {
            onClick();
          }
        }}
        onWheel={(e) => {
          e.preventDefault();
          const currentValue = getValue();
          const delta = e.deltaY > 0 ? -0.02 : 0.02;
          const newValue = Math.max(0, Math.min(1, currentValue + delta));
          onChange(newValue);
        }}
      >
        <div 
          className="absolute top-2 left-1/2 w-1.5 h-8 bg-gray-400 rounded-full transition-transform duration-150 ease-out"
          style={{ 
            transform: `translateX(-50%) rotate(${rotation}deg)`,
            transformOrigin: 'center 85%'
          }}
        />
        
        <svg className="absolute inset-0 pointer-events-none" width="112" height="112">
          <circle
            cx="56"
            cy="56"
            r="48"
            fill="none"
            stroke={mode === 'level' ? 'rgba(34, 197, 94, 0.4)' : 'rgba(251, 191, 36, 0.4)'}
            strokeWidth="4"
            strokeDasharray={`${value * 270 * 48 * Math.PI / 180} ${1000}`}
            strokeDashoffset={-135 * 48 * Math.PI / 180}
            transform="rotate(-135 56 56)"
            className="transition-all duration-150"
          />
        </svg>
        
        {isPressed && (
          <div className="absolute inset-0 rounded-full bg-blue-500/20 animate-ping" />
        )}
        
        {isDragging && (
          <div className="absolute inset-0 rounded-full bg-blue-500/10" />
        )}
      </div>
      
      <div className="absolute -bottom-8 left-1/2 -translate-x-1/2">
        <div className={`text-sm font-bold transition-colors whitespace-nowrap ${
          isDragging ? 'text-blue-400' : 'text-white'
        }`}>
          {getDisplayValue()}
        </div>
      </div>
    </div>
  );
}

export default function ME1Simulator() {
  const [selectedChannel, setSelectedChannel] = useState(1);
  const [encoderMode, setEncoderMode] = useState('level');
  const [isPlaying, setIsPlaying] = useState(false);
  const [channels, setChannels] = useState(Array(16).fill(null));
  const [masterDb, setMasterDb] = useState(-6);
  const [localMicDb, setLocalMicDb] = useState(-20);
  const [localMicEnabled, setLocalMicEnabled] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [instructionMessage, setInstructionMessage] = useState('');
  const [encoderPressed, setEncoderPressed] = useState(false);
  
  const audioEngineRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    const engine = new AudioEngine();
    engine.initialize().catch(error => {
      showInstruction('Error: Audio not supported in this browser', 5000);
      console.error('Audio engine initialization failed:', error);
    });
    audioEngineRef.current = engine;

    // Cleanup on unmount
    return () => {
      if (audioEngineRef.current) {
        audioEngineRef.current.cleanup();
      }
    };
  }, []);

  const showInstruction = (message, duration = 3000) => {
    setInstructionMessage(message);
    setTimeout(() => setInstructionMessage(''), duration);
  };

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files);
    const engine = audioEngineRef.current;

    if (!engine || !engine.context) {
      showInstruction('Error: Audio engine not initialized', 3000);
      return;
    }

    let successCount = 0;
    let failCount = 0;

    const loadedChannels = [];
    for (let i = 0; i < Math.min(files.length, 16); i++) {
      const channel = await engine.loadAudioFile(files[i], i);
      if (channel) {
        loadedChannels.push({ index: i, channel });
        successCount++;
      } else {
        failCount++;
      }
    }

    // Batch update state to avoid race conditions
    if (loadedChannels.length > 0) {
      setChannels(prev => {
        const newChannels = [...prev];
        loadedChannels.forEach(({ index, channel }) => {
          newChannels[index] = channel;
        });
        return newChannels;
      });
    }

    if (failCount > 0) {
      showInstruction(`Loaded ${successCount} files, ${failCount} failed`, 4000);
    } else {
      showInstruction(`${successCount} audio files loaded successfully`, 3000);
    }
  };

  const handleKeySelect = (index) => {
    setSelectedChannel(index);
  };

  const handleEncoderChange = (newValue) => {
    const engine = audioEngineRef.current;
    const channel = channels[selectedChannel];
    
    if (!channel) return;
    
    if (encoderMode === 'level') {
      const newDb = normalizedToDb(newValue);
      engine.updateChannelDb(selectedChannel, newDb);
      setChannels(prev => {
        const newChannels = [...prev];
        newChannels[selectedChannel] = { ...channel, db: newDb };
        return newChannels;
      });
    } else if (encoderMode === 'pan') {
      engine.updateChannelPan(selectedChannel, newValue);
      setChannels(prev => {
        const newChannels = [...prev];
        newChannels[selectedChannel] = { ...channel, pan: newValue };
        return newChannels;
      });
    }
  };

  const handleEncoderClick = () => {
    setEncoderPressed(true);
    setTimeout(() => setEncoderPressed(false), 200);
    setEncoderMode(prev => prev === 'level' ? 'pan' : 'level');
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
  const channelDb = channel?.db || CONFIG.AUDIO.MIN_DB;
  const panPosition = channel ? channel.pan : 0.5;

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 p-4 flex items-center justify-center">
      <div className="absolute top-4 left-4 right-4 flex justify-between items-center z-50">
        <button
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded text-sm transition-all duration-200 hover:scale-105 active:scale-95 shadow-lg hover:shadow-blue-500/50"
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
          className={`px-6 py-2 rounded text-sm font-semibold transition-all duration-200 hover:scale-105 active:scale-95 shadow-lg ${
            isPlaying 
              ? 'bg-red-600 hover:bg-red-700 hover:shadow-red-500/50' 
              : 'bg-green-600 hover:bg-green-700 hover:shadow-green-500/50'
          } text-white`}
        >
          {isPlaying ? 'PAUSE' : 'PLAY'}
        </button>

        <button
          onClick={() => setShowHelp(!showHelp)}
          className="flex items-center gap-2 bg-gray-700 hover:bg-gray-600 text-white px-4 py-2 rounded text-sm transition-all duration-200 hover:scale-105 active:scale-95"
        >
          <HelpCircle size={16} />
          Help
        </button>
      </div>

      {showHelp && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 bg-black/95 border-2 border-yellow-600 p-4 rounded z-50 max-w-xl animate-fadeIn shadow-2xl">
          <h3 className="text-yellow-500 font-bold mb-2 text-sm">ME-1 QUICK START</h3>
          <div className="text-gray-300 text-xs space-y-1">
            <p>• Load audio files and select channels 1-16</p>
            <p>• Drag Level/Pan knob up/down to adjust</p>
            <p>• Slow drag = FINE control, fast drag = COARSE</p>
            <p>• Click encoder to switch Level ↔ Pan mode</p>
          </div>
        </div>
      )}

      {instructionMessage && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 bg-yellow-600 text-black px-4 py-1 rounded font-semibold z-40 text-sm animate-slideDown shadow-lg">
          {instructionMessage}
        </div>
      )}

      <div className="bg-black rounded-2xl shadow-2xl border-8 border-gray-900 p-6 transition-all duration-300 hover:shadow-gray-800/50" style={{ maxWidth: '1100px', width: '100%' }}>
        
        <div className="flex items-start justify-between mb-6">
          
          <div style={{ width: '140px' }} className="flex flex-col items-center gap-2">
            <RotaryKnob
              value={dbToNormalized(localMicDb)}
              onChange={(val) => {
                const db = normalizedToDb(val);
                setLocalMicDb(db);
                if (audioEngineRef.current) {
                  audioEngineRef.current.updateLocalMicDb(db);
                }
              }}
              label="Local Mic"
              size={80}
              showValue={true}
            />
            <button
              onClick={async () => {
                const engine = audioEngineRef.current;
                if (!engine) return;

                if (localMicEnabled) {
                  engine.disableLocalMic();
                  setLocalMicEnabled(false);
                  showInstruction('Local mic disabled', 2000);
                } else {
                  try {
                    await engine.enableLocalMic();
                    setLocalMicEnabled(true);
                    showInstruction('Local mic enabled', 2000);
                  } catch (error) {
                    showInstruction('Error: Could not access microphone', 3000);
                  }
                }
              }}
              className={`w-16 h-7 rounded text-xs font-bold transition-all duration-200 active:scale-95 ${
                localMicEnabled
                  ? 'bg-green-500 text-white shadow-lg shadow-green-500/50'
                  : 'bg-gray-600 text-gray-300 hover:bg-gray-500'
              }`}
            >
              {localMicEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="flex flex-col items-center flex-1 px-4">
            <div className="text-white font-bold text-lg mb-1 tracking-widest">ALLEN&HEATH</div>
            <div className="bg-gray-800 border-2 border-gray-700 rounded px-2 py-0.5 mb-2 inline-block">
              <div className="text-white text-xs font-bold">ME 1</div>
            </div>
            
            <div className="bg-black rounded border-4 border-gray-700 w-full p-4 shadow-inner" style={{ height: '140px' }}>
              <div className="relative h-full">
                <div className="absolute top-0 left-2 transition-all duration-300">
                  <div className="text-yellow-500 font-bold leading-none animate-glow" style={{ fontSize: '60px', fontFamily: 'monospace' }}>
                    {selectedChannel + 1}
                  </div>
                </div>

                {encoderMode === 'pan' && (
                  <div className="absolute bottom-0 left-2 right-20 animate-fadeIn">
                    <div className="text-yellow-500 text-xs mb-1 font-mono">Pan</div>
                    <div className="border-2 border-yellow-500 h-6 relative overflow-hidden">
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="w-px h-full bg-yellow-500/30" />
                      </div>
                      <div 
                        className="absolute top-0 bottom-0 bg-yellow-500 transition-all duration-150 ease-out"
                        style={{ 
                          left: panPosition < 0.5 ? `${panPosition * 100}%` : '50%',
                          right: panPosition > 0.5 ? `${(1 - panPosition) * 100}%` : '50%',
                        }}
                      />
                    </div>
                  </div>
                )}

                {encoderMode === 'level' && (
                  <div className="absolute bottom-0 left-2 right-20 animate-fadeIn">
                    <div className="text-yellow-500 text-xs mb-1 font-mono flex justify-between">
                      <span>Level</span>
                      <span className="font-bold">{formatDb(channelDb)} dB</span>
                    </div>
                    <div className="border-2 border-yellow-500 h-6 relative overflow-hidden">
                      <div 
                        className="absolute left-0 top-0 bottom-0 bg-yellow-500 transition-all duration-150 ease-out"
                        style={{ width: `${dbToNormalized(channelDb) * 100}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="absolute top-0 right-2 flex flex-col items-end">
                  <div className="text-yellow-500 text-xs font-mono mb-1">Pkt</div>
                  <div className="w-5 h-24 border-2 border-yellow-500 relative overflow-hidden">
                    <div 
                      className="absolute bottom-0 left-0 right-0 bg-yellow-500 transition-all duration-100 ease-out"
                      style={{ height: `${dbToNormalized(channelDb) * 100}%` }}
                    />
                    {[-6, -12, -18, -24].map(db => (
                      <div 
                        key={db}
                        className="absolute left-0 right-0 h-px bg-yellow-500/30"
                        style={{ bottom: `${dbToNormalized(db) * 100}%` }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div style={{ width: '140px' }}>
            <RotaryKnob 
              value={dbToNormalized(masterDb)}
              onChange={(val) => {
                const db = normalizedToDb(val);
                setMasterDb(db);
                audioEngineRef.current.updateMasterDb(db);
              }}
              label="Master Level"
              size={80}
              showValue={true}
            />
          </div>
        </div>

        <div className="flex items-center justify-between mb-6">
          
          <div className="flex flex-col items-center gap-2" style={{ width: '140px' }}>
            <button className="w-16 h-8 bg-gray-200 text-gray-800 rounded text-xs font-bold hover:bg-gray-300 active:scale-95 transition-all duration-150 shadow-md hover:shadow-lg">
              Shift
            </button>
            <div className="text-gray-500 text-xs leading-none">Store Preset</div>
            <button className="w-16 h-8 bg-gray-200 text-gray-800 rounded text-xs font-bold hover:bg-gray-300 active:scale-95 transition-all duration-150 shadow-md hover:shadow-lg">
              Recall
            </button>
          </div>

          <div className="flex items-end gap-3 flex-1 justify-center">
            <div className="flex flex-col items-center">
              <div className="text-gray-500 text-xs mb-1">Menu</div>
              <button className="w-16 h-10 bg-gray-300 text-gray-800 rounded text-xs font-bold hover:bg-gray-400 active:scale-95 transition-all duration-150 shadow-md hover:shadow-lg">
                Group
              </button>
            </div>
            <button
              onClick={handleSolo}
              className={`w-16 h-10 rounded text-xs font-bold transition-all duration-200 active:scale-95 ${
                channel?.solo
                  ? 'bg-yellow-500 text-black shadow-lg shadow-yellow-500/50 scale-105'
                  : 'bg-yellow-600/30 text-yellow-200 hover:bg-yellow-600/50 shadow-md'
              }`}
            >
              Solo
            </button>
            <div className="flex flex-col items-center">
              <div className="text-gray-500 text-xs mb-1">Standby</div>
              <button
                onClick={handleMute}
                className={`w-16 h-10 rounded text-xs font-bold transition-all duration-200 active:scale-95 ${
                  channel?.muted
                    ? 'bg-red-500 text-white shadow-lg shadow-red-500/50 scale-105'
                    : 'bg-red-600/30 text-red-200 hover:bg-red-600/50 shadow-md'
                }`}
              >
                Mute
              </button>
            </div>
          </div>

          <div className="flex flex-col items-center" style={{ width: '140px' }}>
            <div className="flex items-center gap-1 mb-2">
              <div className="text-gray-500 text-xs">Exit Menu</div>
              <button className="w-14 h-7 bg-gray-200 text-gray-800 rounded text-xs font-bold hover:bg-gray-300 active:scale-95 transition-all duration-150">
                Master
              </button>
            </div>
            <div className="text-gray-500 text-xs mb-2">Trim All</div>
            <MainEncoder
              channel={channel}
              mode={encoderMode}
              onChange={handleEncoderChange}
              onClick={handleEncoderClick}
              isPressed={encoderPressed}
            />
            <div className="text-white text-xs font-bold mt-10 text-center leading-tight">
              Level/Pan <span className="text-gray-400">(push)</span>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex justify-center gap-2">
            {[0, 1, 2, 3, 4, 5, 6, 7].map(i => (
              <button
                key={i}
                onClick={() => handleKeySelect(i)}
                className={`w-20 h-11 rounded text-base font-bold transition-all duration-300 active:scale-95 ${
                  selectedChannel === i
                    ? 'bg-yellow-500 text-black shadow-xl shadow-yellow-500/50 scale-105 animate-pulse-subtle'
                    : channels[i]
                    ? 'bg-gray-200 text-gray-800 hover:bg-gray-300 hover:scale-105 shadow-md hover:shadow-lg'
                    : 'bg-gray-700 text-gray-500 shadow-inner'
                }`}
              >
                {i + 1}
              </button>
            ))}
          </div>

          <div className="border-2 border-gray-700 rounded h-16 flex items-center justify-center bg-gray-900/50 shadow-inner overflow-hidden">
            <div className="text-gray-600 text-xs font-mono transition-all duration-300">
              {channel ? (
                <span className="animate-fadeIn">{channel.name.toUpperCase()}</span>
              ) : (
                'NO CHANNEL ASSIGNED'
              )}
            </div>
          </div>

          <div className="flex justify-center gap-2">
            {[8, 9, 10, 11, 12, 13, 14, 15].map(i => (
              <button
                key={i}
                onClick={() => handleKeySelect(i)}
                className={`w-20 h-11 rounded text-base font-bold transition-all duration-300 active:scale-95 ${
                  selectedChannel === i
                    ? 'bg-yellow-500 text-black shadow-xl shadow-yellow-500/50 scale-105 animate-pulse-subtle'
                    : channels[i]
                    ? 'bg-gray-200 text-gray-800 hover:bg-gray-300 hover:scale-105 shadow-md hover:shadow-lg'
                    : 'bg-gray-700 text-gray-500 shadow-inner'
                }`}
              >
                {i + 1}
              </button>
            ))}
          </div>
        </div>
      </div>

      <style jsx>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(-10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        
        @keyframes slideDown {
          from { opacity: 0; transform: translate(-50%, -20px); }
          to { opacity: 1; transform: translate(-50%, 0); }
        }
        
        @keyframes glow {
          0%, 100% { filter: drop-shadow(0 0 2px rgba(234, 179, 8, 0.5)); }
          50% { filter: drop-shadow(0 0 8px rgba(234, 179, 8, 0.8)); }
        }
        
        @keyframes pulse-subtle {
          0%, 100% { transform: scale(1.05); }
          50% { transform: scale(1.08); }
        }
        
        .animate-fadeIn {
          animation: fadeIn 0.3s ease-out;
        }
        
        .animate-slideDown {
          animation: slideDown 0.3s ease-out;
        }
        
        .animate-glow {
          animation: glow 2s ease-in-out infinite;
        }
        
        .animate-pulse-subtle {
          animation: pulse-subtle 2s ease-in-out infinite;
        }
      `}</style>
    </div>
  );
}