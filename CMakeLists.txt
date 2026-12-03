cmake_minimum_required(VERSION 3.22)

# Universal binary on macOS (Apple Silicon + Intel). Must be set before project().
if(APPLE)
    set(CMAKE_OSX_DEPLOYMENT_TARGET "10.15" CACHE STRING "Minimum macOS version")
    if(NOT CMAKE_OSX_ARCHITECTURES)
        set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "Build architectures")
    endif()
endif()

project(rei VERSION 0.1.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

option(REI_BUILD_PLUGIN    "Build the plug-in (VST3 / AU / Standalone)" ON)
option(REI_BUILD_TESTS     "Build ReiTests (audio tap / passthrough tests, no GUI)" OFF)
option(REI_COPY_AFTER_BUILD "Copy the plug-ins into the system plug-in folders after building" OFF)
set(REI_JUCE_DIR "" CACHE PATH "Optional path to a local JUCE checkout. If empty, JUCE 8.0.4 is downloaded.")

#-------------------------------------------------------------------------------
# JUCE
#-------------------------------------------------------------------------------
if(REI_JUCE_DIR)
    add_subdirectory(${REI_JUCE_DIR} ${CMAKE_BINARY_DIR}/JUCE)
else()
    include(FetchContent)
    FetchContent_Declare(JUCE
        GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
        GIT_TAG        8.0.4
        GIT_SHALLOW    ON)
    FetchContent_MakeAvailable(JUCE)
endif()

set(REI_COMMON_DEFINITIONS
    JUCE_USE_CURL=0
    JUCE_VST3_CAN_REPLACE_VST2=0
    JUCE_REPORT_APP_USAGE=0
    JUCE_STRICT_REFCOUNTEDPOINTER=1)

#-------------------------------------------------------------------------------
# Plug-in
#-------------------------------------------------------------------------------
if(REI_BUILD_PLUGIN)
    # three.js (+ the GLTF loader) and the VT323 pixel font are bundled inside the plug-in,
    # so REI works offline. Downloaded once at configure time.
    set(REI_THREE "0.160.0")
    set(REI_WEBLIB "${CMAKE_BINARY_DIR}/weblib")
    function(rei_fetch url out)
        if(NOT EXISTS "${out}")
            message(STATUS "rei: downloading ${url}")
            file(DOWNLOAD "${url}" "${out}.part" STATUS st TLS_VERIFY ON)
            list(GET st 0 code)
            if(NOT code EQUAL 0)
                file(REMOVE "${out}.part")
                message(FATAL_ERROR "rei: download failed (${st}): ${url}")
            endif()
            file(RENAME "${out}.part" "${out}")
        endif()
    endfunction()
    rei_fetch("https://cdn.jsdelivr.net/npm/three@${REI_THREE}/build/three.module.js" "${REI_WEBLIB}/three.module.js")
    rei_fetch("https://cdn.jsdelivr.net/npm/three@${REI_THREE}/examples/jsm/loaders/GLTFLoader.js" "${REI_WEBLIB}/GLTFLoader.js")
    rei_fetch("https://cdn.jsdelivr.net/npm/three@${REI_THREE}/examples/jsm/utils/BufferGeometryUtils.js" "${REI_WEBLIB}/BufferGeometryUtils.js")
    rei_fetch("https://raw.githubusercontent.com/google/fonts/main/ofl/vt323/VT323-Regular.ttf" "${REI_WEBLIB}/VT323-Regular.ttf")

    # The loaders import the bare name 'three', which needs an import map (macOS 13.3+ WebKit).
    # Point them at the bundled file instead: /lib/addons/<dir>/x.js -> /lib/three.module.js
    foreach(f GLTFLoader.js BufferGeometryUtils.js)
        file(READ "${REI_WEBLIB}/${f}" src)
        string(REPLACE "from 'three';" "from '../../three.module.js';" src "${src}")
        string(REPLACE "from \"three\";" "from '../../three.module.js';" src "${src}")
        file(WRITE "${REI_WEBLIB}/${f}" "${src}")
    endforeach()

    set(REI_FORMATS VST3 Standalone)
    if(APPLE)
        list(APPEND REI_FORMATS AU)
    endif()

    juce_add_plugin(rei
        COMPANY_NAME               "BUYORBEALOSER"
        BUNDLE_ID                  com.buyorbealoser.rei
        PLUGIN_MANUFACTURER_CODE   Bobl
        PLUGIN_CODE                ReiP
        PRODUCT_NAME               "rei"
        PLUGIN_NAME                "rei."
        DESCRIPTION                "rei. - a 3D DAW pet that lives on your track and reacts to the music"
        FORMATS                    ${REI_FORMATS}
        IS_SYNTH                   FALSE
        NEEDS_MIDI_INPUT           FALSE
        NEEDS_MIDI_OUTPUT          FALSE
        IS_MIDI_EFFECT             FALSE
        EDITOR_WANTS_KEYBOARD_FOCUS TRUE
        NEEDS_WEBVIEW2             TRUE
        VST3_CATEGORIES            Fx Analyzer
        AU_MAIN_TYPE               kAudioUnitType_Effect
        MICROPHONE_PERMISSION_ENABLED TRUE
        MICROPHONE_PERMISSION_TEXT "rei. (standalone) listens to the audio input to dance."
        COPY_PLUGIN_AFTER_BUILD    ${REI_COPY_AFTER_BUILD})

    juce_add_binary_data(rei_web
        HEADER_NAME ReiWeb.h
        NAMESPACE   ReiWeb
        SOURCES
            web/index.html
            web/host.js
            web/brain.js
            web/rei.json
            web/rei_face.png
            web/rei_hoodie.png
            web/rei_invader.png
            ${REI_WEBLIB}/three.module.js
            ${REI_WEBLIB}/GLTFLoader.js
            ${REI_WEBLIB}/BufferGeometryUtils.js
            ${REI_WEBLIB}/VT323-Regular.ttf)

    target_sources(rei PRIVATE
        Source/PluginProcessor.cpp
        Source/PluginEditor.cpp
        Source/ReiView.cpp
        Source/Overlay.cpp
        Source/OverlayPlatform.cpp)
    if(APPLE)
        target_sources(rei PRIVATE Source/OverlayPlatform_mac.mm)
    endif()
    target_include_directories(rei PRIVATE Source)

    target_compile_definitions(rei PUBLIC
        ${REI_COMMON_DEFINITIONS}
        JUCE_WEB_BROWSER=1)
    if(WIN32)
        # WebView2 loader linked statically: nothing extra to ship next to the .vst3
        target_compile_definitions(rei PUBLIC JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1)
    endif()

    target_link_libraries(rei
        PRIVATE
            rei_web
            juce::juce_audio_utils
            juce::juce_gui_extra
            juce::juce_dsp
        PUBLIC
            juce::juce_recommended_config_flags
            juce::juce_recommended_lto_flags
            juce::juce_recommended_warning_flags)
endif()

#-------------------------------------------------------------------------------
# Tests (no GUI, no web view): passthrough is bit-exact, analysis is sane, host transport
#-------------------------------------------------------------------------------
if(REI_BUILD_TESTS)
    juce_add_console_app(ReiTests PRODUCT_NAME "ReiTests")
    target_sources(ReiTests PRIVATE Source/PluginProcessor.cpp Tests/ReiTests.cpp)
    target_include_directories(ReiTests PRIVATE Source)
    target_compile_definitions(ReiTests PRIVATE
        ${REI_COMMON_DEFINITIONS}
        REI_HEADLESS=1
        JUCE_WEB_BROWSER=0
        JUCE_USE_XRANDR=0 JUCE_USE_XINERAMA=0 JUCE_USE_XCURSOR=0)
    target_link_libraries(ReiTests PRIVATE
        juce::juce_audio_processors
        juce::juce_dsp
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
endif()
