#include "PluginProcessor.h"

#if ! REI_HEADLESS
 #include "PluginEditor.h"
#endif

ReiProcessor::ReiProcessor()
    : AudioProcessor (BusesProperties()
                          .withInput  ("Input",  juce::AudioChannelSet::stereo(), true)
                          .withOutput ("Output", juce::AudioChannelSet::stereo(), true))
{
}

ReiProcessor::~ReiProcessor()
{
    overlayWindow.reset();   // its web view talks to this processor: goes first
}

bool ReiProcessor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
    const auto out = layouts.getMainOutputChannelSet();
    if (out != juce::AudioChannelSet::mono() && out != juce::AudioChannelSet::stereo())
        return false;
    return layouts.getMainInputChannelSet() == out;
}

void ReiProcessor::prepareToPlay (double sampleRate, int)
{
    tap.setSampleRate (sampleRate);
}

void ReiProcessor::processBlock (juce::AudioBuffer<float>& buffer, juce::MidiBuffer&)
{
    juce::ScopedNoDenormals noDenormals;

    const int numIn = getTotalNumInputChannels();
    const int numSamples = buffer.getNumSamples();

    // Read-only from here on: the tap gets a const reference.
    const juce::AudioBuffer<float>& input = buffer;
    tap.push (input, numIn, numSamples);

    if (auto* ph = getPlayHead())
    {
        if (const auto pos = ph->getPosition())
        {
            transport.hasTransport.store (true, std::memory_order_relaxed);
            transport.playing.store (pos->getIsPlaying(), std::memory_order_relaxed);
            if (const auto bpm = pos->getBpm())
                transport.bpm.store (*bpm, std::memory_order_relaxed);
            if (const auto ppq = pos->getPpqPosition())
                transport.ppq.store (*ppq, std::memory_order_relaxed);
        }
    }

    // Only output channels that have no matching input (none with the supported layouts)
    // are cleared, as every JUCE effect does. Channels carrying the track are never written.
    for (int c = numIn; c < getTotalNumOutputChannels(); ++c)
        buffer.clear (c, 0, numSamples);
}

bool ReiProcessor::hasEditor() const
{
   #if REI_HEADLESS
    return false;
   #else
    return true;
   #endif
}

juce::AudioProcessorEditor* ReiProcessor::createEditor()
{
   #if REI_HEADLESS
    return nullptr;
   #else
    return new ReiEditor (*this);
   #endif
}

ReiProcessor::UiState ReiProcessor::getUiState() const
{
    const juce::ScopedLock sl (uiLock);
    return ui;
}

void ReiProcessor::setUiState (const UiState& s)
{
    const juce::ScopedLock sl (uiLock);
    ui = s;
}

void ReiProcessor::getStateInformation (juce::MemoryBlock& dest)
{
    const auto s = getUiState();
    juce::ValueTree t ("REI");
    t.setProperty ("version", 1, nullptr);
    t.setProperty ("state", s.state, nullptr);
    t.setProperty ("spr", s.spr, nullptr);
    t.setProperty ("width", s.width, nullptr);
    t.setProperty ("height", s.height, nullptr);
    t.setProperty ("overlay", s.overlay, nullptr);
    t.setProperty ("onTop", s.onTop, nullptr);
    if (auto xml = t.createXml())
        copyXmlToBinary (*xml, dest);
}

void ReiProcessor::setStateInformation (const void* data, int size)
{
    if (auto xml = getXmlFromBinary (data, size))
    {
        const auto t = juce::ValueTree::fromXml (*xml);
        if (! t.hasType ("REI"))
            return;
        UiState s;
        s.state  = t.getProperty ("state").toString();
        s.spr    = t.getProperty ("spr").toString();
        s.width  = juce::jlimit (420, 4000, (int) t.getProperty ("width", 960));
        s.height = juce::jlimit (320, 3000, (int) t.getProperty ("height", 600));
        s.overlay = (bool) t.getProperty ("overlay", true);
        s.onTop   = (bool) t.getProperty ("onTop", true);
        setUiState (s);
    }
}

#if ! REI_HEADLESS
juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new ReiProcessor();
}
#endif
