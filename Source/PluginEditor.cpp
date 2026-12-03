#include "PluginEditor.h"
#include "ReiWeb.h"

namespace
{
    const char* mimeFor (const juce::String& name)
    {
        if (name.endsWithIgnoreCase (".html")) return "text/html";
        if (name.endsWithIgnoreCase (".js"))   return "text/javascript";
        if (name.endsWithIgnoreCase (".json")) return "application/json";
        if (name.endsWithIgnoreCase (".png"))  return "image/png";
        if (name.endsWithIgnoreCase (".ttf"))  return "font/ttf";
        return "application/octet-stream";
    }

    /** Every bundled file is looked up by its file name (they are all unique):
        "/" -> index.html, "/lib/addons/loaders/GLTFLoader.js" -> GLTFLoader.js, ... */
    std::optional<juce::WebBrowserComponent::Resource> getResource (const juce::String& url)
    {
        auto path = url.upToFirstOccurrenceOf ("?", false, false).upToFirstOccurrenceOf ("#", false, false);
        auto name = path.fromLastOccurrenceOf ("/", false, false);
        if (name.isEmpty())
            name = "index.html";

        for (int i = 0; i < ReiWeb::namedResourceListSize; ++i)
        {
            if (name == juce::String (ReiWeb::getNamedResourceOriginalFilename (ReiWeb::namedResourceList[i])))
            {
                int size = 0;
                if (auto* data = ReiWeb::getNamedResource (ReiWeb::namedResourceList[i], size))
                {
                    std::vector<std::byte> bytes ((size_t) size);
                    std::memcpy (bytes.data(), data, (size_t) size);
                    return juce::WebBrowserComponent::Resource { std::move (bytes), mimeFor (name) };
                }
            }
        }
        return std::nullopt;
    }

    juce::var makeObject (std::initializer_list<std::pair<const char*, juce::var>> props)
    {
        auto* o = new juce::DynamicObject();
        for (auto& p : props)
            o->setProperty (p.first, p.second);
        return juce::var (o);
    }
}

juce::WebBrowserComponent::Options ReiEditor::makeOptions()
{
    using Options = juce::WebBrowserComponent::Options;

    const auto dataDir = juce::File::getSpecialLocation (juce::File::userApplicationDataDirectory)
                             .getChildFile ("BUYORBEALOSER").getChildFile ("rei").getChildFile ("webview");

    return Options{}
        .withBackend (Options::Backend::webview2)
        .withWinWebView2Options (Options::WinWebView2{}
                                     .withUserDataFolder (dataDir)
                                     .withBackgroundColour (juce::Colour (0xff101116))
                                     .withStatusBarDisabled())
        .withNativeIntegrationEnabled()
        .withKeepPageLoadedWhenBrowserIsHidden()
        .withResourceProvider ([] (const juce::String& url) { return getResource (url); })
        .withEventListener ("reiHello", [this] (const juce::var&) { sendInit(); })
        .withEventListener ("reiSave",  [this] (const juce::var& v) { onSave (v); })
        .withEventListener ("reiLog",   [] (const juce::var& v) { log ("page: " + v.getProperty ("msg", {}).toString()); });
}

ReiEditor::ReiEditor (ReiProcessor& p)
    : AudioProcessorEditor (p), processor (p), web (makeOptions())
{
    addAndMakeVisible (web);

    const auto ui = processor.getUiState();
    setResizable (true, true);
    setResizeLimits (420, 320, 4000, 3000);
    setSize (ui.width, ui.height);

    web.goToURL (juce::WebBrowserComponent::getResourceProviderRoot());
    log ("editor opened, web view loading " + juce::WebBrowserComponent::getResourceProviderRoot());

    startTimerHz (60);
}

ReiEditor::~ReiEditor()
{
    stopTimer();
}

void ReiEditor::paint (juce::Graphics& g)
{
    g.fillAll (juce::Colour (0xff101116));
}

void ReiEditor::resized()
{
    web.setBounds (getLocalBounds());

    auto ui = processor.getUiState();
    ui.width = getWidth();
    ui.height = getHeight();
    processor.setUiState (ui);
}

void ReiEditor::sendInit()
{
    const auto ui = processor.getUiState();
    web.emitEventIfBrowserIsVisible ("reiInit", makeObject ({ { "state", ui.state }, { "spr", ui.spr } }));
}

void ReiEditor::onSave (const juce::var& v)
{
    auto ui = processor.getUiState();
    ui.state = v.getProperty ("state", {}).toString();
    ui.spr = v.getProperty ("spr", {}).toString();
    processor.setUiState (ui);
}

void ReiEditor::timerCallback()
{
    analyser.analyse (processor.tap, result);

    const auto& t = processor.transport;
    web.emitEventIfBrowserIsVisible ("reiFrame", makeObject ({
        { "hasTransport", t.hasTransport.load() },
        { "playing", t.playing.load() },
        { "bpm", t.bpm.load() },
        { "ppq", t.ppq.load() },
        { "rms", result.rms },
        { "peak", result.peak },
        { "clip", (int) result.clip },
        { "sr", processor.tap.getSampleRate() },
        { "fd", juce::Base64::toBase64 (result.bytes.data(), result.bytes.size()) } }));
}

void ReiEditor::log (const juce::String& msg)
{
    // A small log next to the web view data, handy when testing inside a DAW.
    static const auto file = juce::File::getSpecialLocation (juce::File::tempDirectory).getChildFile ("rei-log.txt");
    if (file.getSize() > 256 * 1024)
        file.deleteFile();
    file.appendText (juce::Time::getCurrentTime().toString (true, true) + "  " + msg + "\n");
    juce::Logger::writeToLog ("rei. " + msg);
}
