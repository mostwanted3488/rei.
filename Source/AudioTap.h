#pragma once

#include <juce_audio_basics/juce_audio_basics.h>
#include <juce_dsp/juce_dsp.h>
#include <array>
#include <atomic>

namespace rei
{

/** Read-only tap on the track's audio.

    Audio thread  : push() copies a mono mix into a fixed ring of atomics and counts clipped
                    samples. No allocation, no lock, no system call. The buffer it receives is
                    const: the signal can't be modified from here.
    Message thread: AudioAnalyser reads the newest 2048 samples and computes what the page used
                    to get from WebAudio's AnalyserNode (RMS, peak, 1024 spectrum bytes). */
class AudioTap
{
public:
    static constexpr int kRingSize = 8192;   // power of two

    void setSampleRate (double sr) noexcept { sampleRate.store (sr > 0 ? sr : 48000.0, std::memory_order_relaxed); }
    double getSampleRate() const noexcept   { return sampleRate.load (std::memory_order_relaxed); }

    void push (const juce::AudioBuffer<float>& buffer, int numChannels, int numSamples) noexcept
    {
        numChannels = juce::jmin (numChannels, buffer.getNumChannels());
        if (numChannels <= 0 || numSamples <= 0)
            return;

        const float norm = 1.0f / (float) numChannels;
        auto w = writePos.load (std::memory_order_relaxed);
        juce::uint32 clips = 0;

        for (int i = 0; i < numSamples; ++i)
        {
            float m = 0.0f;
            for (int c = 0; c < numChannels; ++c)
            {
                const float v = buffer.getReadPointer (c)[i];
                if (std::abs (v) >= 0.999f)
                    ++clips;
                m += v;
            }
            ring[(size_t) (w & (kRingSize - 1))].store (m * norm, std::memory_order_relaxed);
            ++w;
        }

        writePos.store (w, std::memory_order_release);
        if (clips != 0)
            clipCount.fetch_add (clips, std::memory_order_relaxed);
    }

    /** Copies the newest n samples (n <= kRingSize / 2) into dst, oldest first. */
    void readLatest (float* dst, int n) const noexcept
    {
        const auto w = writePos.load (std::memory_order_acquire);
        auto r = w - (juce::uint32) n;
        for (int i = 0; i < n; ++i, ++r)
            dst[i] = ring[(size_t) (r & (kRingSize - 1))].load (std::memory_order_relaxed);
    }

    /** Clipped samples since the previous call. */
    juce::uint32 takeClipCount() noexcept { return clipCount.exchange (0, std::memory_order_relaxed); }

    juce::uint32 getWritePosition() const noexcept { return writePos.load (std::memory_order_acquire); }

private:
    std::array<std::atomic<float>, kRingSize> ring {};
    std::atomic<juce::uint32> writePos { 0 };
    std::atomic<juce::uint32> clipCount { 0 };
    std::atomic<double> sampleRate { 48000.0 };
};

/** Host transport, written by the audio thread once per block. */
struct TransportState
{
    std::atomic<bool>   hasTransport { false };
    std::atomic<bool>   playing { false };
    std::atomic<double> bpm { 120.0 };
    std::atomic<double> ppq { 0.0 };
};

/** Message-thread analysis that mirrors the page's WebAudio AnalyserNode
    (fftSize 2048, Blackman window, smoothing 0.55, -95..-15 dB mapped to 0..255). */
class AudioAnalyser
{
public:
    static constexpr int kOrder = 11, kSize = 1 << kOrder, kBins = kSize / 2;

    struct Result
    {
        float rms = 0.0f, peak = 0.0f;
        juce::uint32 clip = 0;
        std::array<juce::uint8, kBins> bytes {};
    };

    AudioAnalyser()
    {
        for (int i = 0; i < kSize; ++i)
        {
            const double a = juce::MathConstants<double>::twoPi * i / (double) kSize;
            window[(size_t) i] = (float) (0.42 - 0.5 * std::cos (a) + 0.08 * std::cos (2.0 * a));
        }
    }

    void analyse (AudioTap& tap, Result& out)
    {
        tap.readLatest (time.data(), kSize);

        double sum = 0.0;
        float pk = 0.0f;
        for (int i = 0; i < kSize; ++i)
        {
            const float v = time[(size_t) i];
            sum += (double) v * v;
            pk = juce::jmax (pk, std::abs (v));
            fftData[(size_t) i] = v * window[(size_t) i];
        }
        std::fill (fftData.begin() + kSize, fftData.end(), 0.0f);

        // silence for a while (host stopped, no audio arriving): decay instead of freezing
        const auto wp = tap.getWritePosition();
        if (wp == lastWritePos)
        {
            ++staleFrames;
            if (staleFrames > 3)
            {
                sum = 0.0; pk = 0.0f;
                std::fill (fftData.begin(), fftData.end(), 0.0f);
            }
        }
        else
        {
            staleFrames = 0;
        }
        lastWritePos = wp;

        out.rms  = (float) std::sqrt (sum / kSize);
        out.peak = pk;
        out.clip = tap.takeClipCount();

        fft.performFrequencyOnlyForwardTransform (fftData.data(), true);

        constexpr float minDb = -95.0f, maxDb = -15.0f, k = 0.55f;
        for (int b = 0; b < kBins; ++b)
        {
            const float mag = fftData[(size_t) b] / (float) kSize;
            smooth[(size_t) b] = k * smooth[(size_t) b] + (1.0f - k) * mag;
            const float db = 20.0f * std::log10 (juce::jmax (1.0e-12f, smooth[(size_t) b]));
            const float u = (db - minDb) / (maxDb - minDb);
            out.bytes[(size_t) b] = (juce::uint8) juce::jlimit (0, 255, (int) std::floor (u * 255.0f));
        }
    }

private:
    juce::dsp::FFT fft { kOrder };
    std::array<float, kSize> time {}, window {};
    std::array<float, kSize * 2> fftData {};
    std::array<float, kBins> smooth {};
    juce::uint32 lastWritePos = 0;
    int staleFrames = 0;
};

} // namespace rei
