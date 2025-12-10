#!/bin/bash

echo "🎧 ME-1 Training Simulator - Web Deployment"
echo "=============================================="

# Check if files exist
if [ ! -f "index.html" ]; then
    echo "❌ Error: index.html not found"
    exit 1
fi

if [ ! -d "audio" ]; then
    echo "❌ Error: audio folder not found"
    exit 1
fi

echo "✅ Files ready for deployment"
echo ""
echo "🚀 Deployment Options:"
echo "1. GitHub Pages (Free)"
echo "2. Netlify (Free) - Drag this folder to netlify.com"
echo "3. Vercel (Free) - Connect GitHub repo to vercel.com"
echo ""
echo "📁 Upload these files to your chosen platform:"
ls -la
echo ""
echo "🎵 Audio files included:"
ls -la audio/
echo ""
echo "🌐 Your simulator will be ready at your chosen URL!"
