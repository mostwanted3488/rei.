#pragma once

#include <juce_audio_processors/juce_audio_processors.h>
#include "AudioTap.h"

/** rei. — the audio side does one thing: watch. processBlock never writes to the buffer
    (the input passes through untouched); it only copies a mono mix into a lock-free tap and
    reads the host transport. */
class ReiProcessor final : public juce::AudioProcessor
{
public:
    ReiProcessor();
    ~ReiProcessor() override;

    void prepareToPlay (double sampleRate, int samplesPerBlock) override;
    void releaseResources() override {}
    bool isBusesLayoutSupported (const BusesLayout&) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;
    using juce::AudioProcessor::processBlock;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override;

    const juce::String getName() const override { return "rei."; }
    bool acceptsMidi() const override  { return false; }
    bool producesMidi() const override { return false; }
    bool isMidiEffect() const override { return false; }
    double getTailLengthSeconds() const override { return 0.0; }

    int getNumPrograms() override    { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}

    void getStateInformation (juce::MemoryBlock&) override;
    void setStateInformation (const void*, int) override;

    rei::AudioTap tap;
    rei::TransportState transport;

    /** Page settings (JSON strings written by the page) + editor size. Not used by the audio thread. */
    struct UiState { juce::String state, spr; int width = 960, height = 600; bool overlay = true, onTop = true; };
    UiState getUiState() const;
    void setUiState (const UiState&);

    /** The transparent window REI lives in (OverlayWindow). Message thread only. It belongs to
        the processor so that closing the plug-in window keeps her on screen. */
    std::unique_ptr<juce::Component> overlayWindow;

private:
    mutable juce::CriticalSection uiLock;
    UiState ui;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (ReiProcessor)
};
