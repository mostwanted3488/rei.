// ReiTests — runs the real ReiProcessor (without its web editor) and checks:
//   1. the audio passes through bit-exact (rei. never modifies the signal), mono and stereo
//   2. clipped samples are counted, RMS / peak match the input
//   3. the spectrum bytes peak at the right bin for a sine
//   4. host transport (bpm / ppq / playing) reaches the shared state
//   5. state save / restore round-trips
#include "PluginProcessor.h"
#include <cstdio>

static int failures = 0;
static void check (bool ok, const char* name, const juce::String& extra = {})
{
    std::printf ("%s %s%s\n", ok ? "OK  " : "FAIL", name, extra.isEmpty() ? "" : (" - " + extra).toRawUTF8());
    if (! ok) ++failures;
}

struct FakePlayHead : juce::AudioPlayHead
{
    bool playing = true; double bpm = 140.0, ppq = 0.0;
    juce::Optional<PositionInfo> getPosition() const override
    {
        PositionInfo p;
        p.setIsPlaying (playing);
        p.setBpm (bpm);
        p.setPpqPosition (ppq);
        return p;
    }
};

static bool runPassthrough (int channels, int blocks, juce::String& info)
{
    ReiProcessor p;
    juce::AudioProcessor::BusesLayout layout;
    const auto set = channels == 1 ? juce::AudioChannelSet::mono() : juce::AudioChannelSet::stereo();
    layout.inputBuses.add (set);
    layout.outputBuses.add (set);
    if (! p.setBusesLayout (layout)) { info = "layout refused"; return false; }

    p.setRateAndBufferSizeDetails (48000.0, 512);
    p.prepareToPlay (48000.0, 512);

    juce::Random rng (1234);
    juce::AudioBuffer<float> buf (channels, 512), ref (channels, 512);
    juce::MidiBuffer midi;
    double maxDiff = 0.0;
    for (int b = 0; b < blocks; ++b)
    {
        for (int c = 0; c < channels; ++c)
            for (int i = 0; i < 512; ++i)
                buf.setSample (c, i, (rng.nextFloat() * 2.0f - 1.0f) * 1.6f);   // includes values over 0 dBFS
        ref.makeCopyOf (buf);
        p.processBlock (buf, midi);
        for (int c = 0; c < channels; ++c)
            if (std::memcmp (buf.getReadPointer (c), ref.getReadPointer (c), sizeof (float) * 512) != 0)
            {
                for (int i = 0; i < 512; ++i)
                    maxDiff = juce::jmax (maxDiff, (double) std::abs (buf.getSample (c, i) - ref.getSample (c, i)));
                info = "differs, max diff " + juce::String (maxDiff);
                return false;
            }
    }
    info = juce::String (blocks) + " blocks x " + juce::String (channels) + " ch, memcmp identical";
    return true;
}

int main()
{
    juce::ScopedJuceInitialiser_GUI juceInit;

    {
        juce::String info;
        check (runPassthrough (2, 400, info), "stereo passthrough is bit-exact", info);
        check (runPassthrough (1, 400, info), "mono passthrough is bit-exact", info);
    }

    ReiProcessor p;
    p.setRateAndBufferSizeDetails (48000.0, 480);
    p.prepareToPlay (48000.0, 480);
    FakePlayHead head;
    p.setPlayHead (&head);
    juce::MidiBuffer midi;
    rei::AudioAnalyser an;
    rei::AudioAnalyser::Result r;

    // 1 kHz sine at -6 dBFS, 0.5 s
    juce::AudioBuffer<float> buf (2, 480);
    double phase = 0.0;
    for (int b = 0; b < 50; ++b)
    {
        for (int i = 0; i < 480; ++i, phase += juce::MathConstants<double>::twoPi * 1000.0 / 48000.0)
            buf.setSample (0, i, (float) (0.5 * std::sin (phase))), buf.setSample (1, i, buf.getSample (0, i));
        head.ppq = b * 480.0 / 48000.0 * head.bpm / 60.0;
        p.processBlock (buf, midi);
    }
    for (int k = 0; k < 4; ++k) an.analyse (p.tap, r);   // let the 0.55 smoothing settle a bit

    check (std::abs (r.rms - 0.3536f) < 0.01f, "RMS of a -6 dBFS sine", juce::String (r.rms, 4));
    check (std::abs (r.peak - 0.5f) < 0.01f, "peak of a -6 dBFS sine", juce::String (r.peak, 4));
    check (r.clip == 0, "no clip counted on a clean signal", juce::String ((int) r.clip));

    int best = 0;
    for (int i = 1; i < rei::AudioAnalyser::kBins; ++i)
        if (r.bytes[(size_t) i] > r.bytes[(size_t) best]) best = i;
    const double binHz = 48000.0 / rei::AudioAnalyser::kSize;
    check (std::abs (best * binHz - 1000.0) < 2.0 * binHz, "spectrum peak at 1 kHz",
           juce::String (best * binHz, 1) + " Hz, byte " + juce::String ((int) r.bytes[(size_t) best]));
    check (r.bytes[(size_t) best] > 200 && r.bytes[400] < 80, "spectrum bytes in WebAudio's 0..255 range",
           juce::String ((int) r.bytes[(size_t) best]) + " at peak, " + juce::String ((int) r.bytes[400]) + " at 9.4 kHz");

    check (p.transport.hasTransport.load() && p.transport.playing.load(), "host transport seen as playing");
    check (std::abs (p.transport.bpm.load() - 140.0) < 1e-9, "host BPM", juce::String (p.transport.bpm.load()));
    check (std::abs (p.transport.ppq.load() - 49 * 480.0 / 48000.0 * 140.0 / 60.0) < 1e-9, "host ppq", juce::String (p.transport.ppq.load(), 4));
    head.playing = false; p.processBlock (buf, midi);
    check (! p.transport.playing.load(), "host stop seen");

    // clipping: 3 samples over full scale in each channel
    buf.clear();
    buf.setSample (0, 10, 1.3f); buf.setSample (0, 11, -1.2f); buf.setSample (1, 12, 1.0f);
    p.processBlock (buf, midi);
    an.analyse (p.tap, r);
    check (r.clip == 3, "clipped samples counted", juce::String ((int) r.clip));
    an.analyse (p.tap, r);
    check (r.clip == 0, "clip counter resets after being read", juce::String ((int) r.clip));

    // silence: no new audio for a few frames -> analysis decays to zero instead of freezing
    for (int k = 0; k < 6; ++k) an.analyse (p.tap, r);
    check (r.rms == 0.0f && r.peak == 0.0f, "no audio arriving -> silent analysis");

    // state round-trip
    ReiProcessor::UiState s;
    s.state = "{\"s\":{\"size\":1.3},\"place\":{\"x\":0.4}}"; s.spr = "{\"x\":0.1}"; s.width = 1111; s.height = 777; s.overlay = false; s.onTop = false;
    p.setUiState (s);
    juce::MemoryBlock mb; p.getStateInformation (mb);
    ReiProcessor q; q.setStateInformation (mb.getData(), (int) mb.getSize());
    const auto t = q.getUiState();
    check (t.state == s.state && t.spr == s.spr && t.width == 1111 && t.height == 777 && ! t.overlay && ! t.onTop, "state save / restore", juce::String ((int) mb.getSize()) + " bytes");

    std::printf ("\n%s (%d failure%s)\n", failures ? "FAILED" : "ALL TESTS PASSED", failures, failures == 1 ? "" : "s");
    return failures ? 1 : 0;
}
