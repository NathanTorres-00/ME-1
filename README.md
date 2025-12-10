# ME-1 Emulator - Quick Start Guide

## The Problem We Fixed

When you open HTML files directly from your file system (`file:///...`), browsers block the `fetch()` API from loading other local files due to CORS (Cross-Origin Resource Sharing) security restrictions.

**Error you were seeing:**
```
Access to fetch at 'file:///.../AG.m4a' from origin 'null' has been blocked by CORS policy
```

## The Solution: Local Web Server

To make the preloaded tracks work, you need to serve the files through a local web server using the `http://` protocol instead of `file://`.

## How to Use the Praise Emulator

### Step 1: Start the Local Server

Open Terminal and run:

```bash
cd /Users/nathantorres/Downloads/ME-1
python3 -m http.server 8080
```

You should see:
```
Serving HTTP on :: port 8080 (http://[::]:8080/) ...
```

**Keep this terminal window open** while using the emulator.

### Step 2: Open the Emulator in Your Browser

Go to: **http://localhost:8080/me1-emulator-praise.html**

The emulator will:
1. Show a loading overlay
2. Load all 16 tracks automatically
3. Display "Loaded 16 tracks - Ready to mix!"
4. You can now click **Play** and start mixing!

### Step 3: When You're Done

Press `Ctrl+C` in the Terminal window to stop the server.

## Both Versions Available

### 1. General Version (Load Your Own Files)
**URL:** http://localhost:8080/me1-emulator-v2.html

- Click "Load Audio Stems" button
- Select up to 16 audio files from your computer
- Works with any audio files (no server needed for this version)

### 2. Praise Version (Preloaded Tracks)
**URL:** http://localhost:8080/me1-emulator-praise.html

- Automatically loads 16 tracks from "Praise - Can You Imagine"
- **Requires local server** to work
- Ready to play immediately

## Troubleshooting

**Q: I see "0 / 16 channels" and nothing loads**
- Make sure you're accessing via `http://localhost:8080/...` not `file:///...`
- Check that the Python server is still running in Terminal

**Q: Server won't start - "Address already in use"**
- Port 8080 is already being used
- Try a different port: `python3 -m http.server 8081`
- Then use: `http://localhost:8081/me1-emulator-praise.html`

**Q: Can I bookmark the URL?**
- Yes! Bookmark `http://localhost:8080/me1-emulator-praise.html`
- Just remember to start the server first before opening the bookmark

## Quick Reference

```bash
# Start server
cd /Users/nathantorres/Downloads/ME-1
python3 -m http.server 8080

# Open in browser
# http://localhost:8080/me1-emulator-praise.html

# Stop server
# Press Ctrl+C in Terminal
```

---

**Pro Tip:** You can create a simple script to start the server automatically. Create a file called `start-server.sh`:

```bash
#!/bin/bash
cd /Users/nathantorres/Downloads/ME-1
python3 -m http.server 8080
```

Make it executable: `chmod +x start-server.sh`

Then just run: `./start-server.sh`
