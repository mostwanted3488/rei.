# rei.

A 3D DAW pet by **BUYORBEALOSER**. REI lives **on top of your DAW**, like a PNG: no window,
no background, just her. Drag her anywhere and drop her. She listens to the track the plug-in
is on: she dances when the music plays, falls asleep in silence and follows your mouse. She never
gets angry by herself (the angry animations are only in the animation menu). Clicks around her go to the DAW as usual.

The plug-in window is a small panel: *Always on top*, *Bring REI to this screen*, and
*Show REI in this window* (the old in-window mode). Closing it keeps REI on screen.
Right-click REI for her menu and settings.

- Formats: VST3 (Windows + macOS universal), AU (macOS), Standalone
- The audio is **never modified**: `processBlock` only reads the buffer (a const reference)
  into a lock-free tap. No allocation, no lock and no graphics call on the audio thread.
- Transport (play / stop, BPM, position) comes from the host.

## Install

Download the zip for your system from the latest release: https://github.com/mostwanted3488/rei./releases/latest

| | Windows | macOS |
|---|---|---|
| VST3 | unzip `rei.vst3` into `C:\Program Files\Common Files\VST3\` | unzip `rei.vst3` into `~/Library/Audio/Plug-Ins/VST3/` |
| AU | — | unzip `rei.component` into `~/Library/Audio/Plug-Ins/Components/` |

Put **rei.** on a mixer insert (FL Studio: Mixer → slot → *More plugins* → rescan) and open it.
Windows needs the Microsoft Edge WebView2 runtime (already installed on Windows 10/11).

macOS: the build is ad-hoc signed, not notarised. Logs: `%TEMP%\\rei-log.txt` (Windows), `~/Library/Caches/rei/rei-log.txt` (macOS).

If macOS refuses to load it, run
`xattr -dr com.apple.quarantine ~/Library/Audio/Plug-Ins/VST3/rei.vst3` (same for the `.component`).

## How it is built

```
web/            the page: index.html (scene, UI), brain.js (behaviour engine), host.js (plug-in bridge),
                rei.json + PNGs (the locked REI v2 model)
Source/         JUCE plug-in: PluginProcessor (read-only tap + transport), PluginEditor (panel),
                ReiView (web view + bridge), Overlay + OverlayPlatform (transparent window, Win / mac),
                AudioTap.h (lock-free ring + analysis mirroring WebAudio's AnalyserNode)
Tests/          ReiTests: bit-exact passthrough, analysis, transport, state
Tests/web/      page tests in Node (browser mode + plug-in mode)
```

three.js r160, its GLTF loader and the VT323 font are downloaded at configure time and bundled
inside the plug-in, so it works offline.

```
cmake -S . -B build -DREI_BUILD_TESTS=ON
cmake --build build --config Release --target rei_VST3
```

On Windows, install the WebView2 SDK first (see `.github/workflows/build.yml`).

## Not done yet


- Link with spectr (optional, later).
