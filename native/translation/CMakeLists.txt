cmake_minimum_required(VERSION 3.24)
project(miteiru-translate LANGUAGES C CXX)

include(FetchContent)

if(MSVC AND CMAKE_SYSTEM_PROCESSOR MATCHES "^(AMD64|x86_64)$")
  # Make the x64 download self-contained, including the MSVC runtime. Trim
  # build-machine paths from dependency diagnostics that expand __FILE__.
  set(CMAKE_POLICY_DEFAULT_CMP0091 NEW)
  # cpu_features still declares a CMake version older than 3.5.
  set(CMAKE_POLICY_VERSION_MINIMUM 3.5)
  set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
  add_compile_options(/utf-8 /bigobj "/d1trimfile:${CMAKE_BINARY_DIR}/")
  set(STATIC_WINDOWS_TRANSLATOR ON)
endif()

set(SPM_ENABLE_SHARED OFF CACHE BOOL "")
set(SPM_ENABLE_TCMALLOC OFF CACHE BOOL "")
FetchContent_Declare(spm
  URL https://codeload.github.com/google/sentencepiece/tar.gz/refs/tags/v0.2.1
  URL_HASH SHA256=c1a59e9259c9653ad0ade653dadff074cd31f0a6ff2a11316f67bee4189a8f1b)
FetchContent_MakeAvailable(spm)

add_executable(miteiru-translate main.cpp)
target_compile_features(miteiru-translate PRIVATE cxx_std_17)
target_include_directories(miteiru-translate PRIVATE "${spm_SOURCE_DIR}/src")
target_link_libraries(miteiru-translate PRIVATE sentencepiece-static)
install(TARGETS miteiru-translate DESTINATION . COMPONENT translator)

function(translator_license file name)
  install(FILES "${file}" DESTINATION licenses RENAME "${name}.txt" COMPONENT translator)
endfunction()
translator_license("${CMAKE_CURRENT_SOURCE_DIR}/../../LICENSE.md" Miteiru)
translator_license("${spm_SOURCE_DIR}/LICENSE" SentencePiece)
foreach(component absl darts_clone esaxx protobuf-lite)
  translator_license("${spm_SOURCE_DIR}/third_party/${component}/LICENSE" "${component}")
endforeach()
translator_license("${CMAKE_CURRENT_SOURCE_DIR}/THIRD_PARTY_NOTICES.txt" THIRD_PARTY_NOTICES)

if(STATIC_WINDOWS_TRANSLATOR)
  # GitHub source archives omit submodules. Populate only the pinned CPU
  # dependencies from CTranslate2 v4.9.4 and Ruy before configuring the library.
  FetchContent_Declare(ct2
    URL https://codeload.github.com/OpenNMT/CTranslate2/tar.gz/refs/tags/v4.9.4
    URL_HASH SHA256=c4f13f77e856aacadd0801e52e43fb7605dacd57ac69a135deb4ed1254fffcd3
    SOURCE_SUBDIR download-only)
  FetchContent_MakeAvailable(ct2)
  set(third_party "${ct2_SOURCE_DIR}/third_party")
  function(ct2_dependency name repo revision hash subdir)
    FetchContent_Declare(${name}
      URL "https://codeload.github.com/${repo}/tar.gz/${revision}"
      URL_HASH "SHA256=${hash}"
      SOURCE_DIR "${third_party}/${subdir}"
      SOURCE_SUBDIR download-only)
    FetchContent_MakeAvailable(${name})
  endfunction()
  ct2_dependency(ct2_spdlog gabime/spdlog 27cb4c76708608465c413f6d0e6b8d99a4d84302
    7d512b37019b61646cd6fd1e48f52a3cf3e098f36b33ba9c059fe51301ff40b3 spdlog)
  ct2_dependency(ct2_cpu_features google/cpu_features 8a494eb1e158ec2050e5f699a504fbc9b896a43b
    9b2019dae7608630ab985129a5c3263fc788e4f82e26965a8d8c33b8c035802e cpu_features)
  ct2_dependency(ct2_ruy google/ruy 922de128296c181e812eba5a1038898e04b51253
    82b6117fff1fe4913eb57d5f9d0361f056b8207e056def318d30b1b2b1cbab21 ruy)
  ct2_dependency(ct2_cpuinfo pytorch/cpuinfo 082deffc80ce517f81dc2f3aebe6ba671fcd09c9
    4379348ec3127b37e854a0a66f85ea1d3c606e5f3a6dce235dc9c69ce663c026 ruy/third_party/cpuinfo)

  set(BUILD_SHARED_LIBS OFF CACHE BOOL "")
  set(BUILD_CLI OFF CACHE BOOL "")
  set(WITH_MKL OFF CACHE BOOL "")
  set(WITH_DNNL OFF CACHE BOOL "")
  set(WITH_RUY ON CACHE BOOL "")
  set(OPENMP_RUNTIME NONE CACHE STRING "")
  add_subdirectory("${ct2_SOURCE_DIR}" "${ct2_BINARY_DIR}" EXCLUDE_FROM_ALL)
  if(CMAKE_GENERATOR MATCHES "Visual Studio")
    target_compile_options(ctranslate2 PRIVATE /MP8)
    target_compile_options(sentencepiece-static PRIVATE /MP6)
  endif()
  target_link_libraries(miteiru-translate PRIVATE ctranslate2)
  target_link_options(miteiru-translate PRIVATE /Brepro /INCREMENTAL:NO)

  translator_license("${ct2_SOURCE_DIR}/LICENSE" CTranslate2)
  translator_license("${third_party}/ruy/LICENSE" Ruy)
  translator_license("${third_party}/ruy/third_party/cpuinfo/LICENSE" cpuinfo)
  translator_license("${third_party}/ruy/third_party/cpuinfo/deps/clog/LICENSE" clog)
  translator_license("${third_party}/cpu_features/LICENSE" cpu_features)
  translator_license("${third_party}/spdlog/LICENSE" spdlog)
  translator_license("${third_party}/spdlog/include/spdlog/fmt/bundled/fmt.license.rst" fmt)
else()
  find_package(CTranslate2 CONFIG REQUIRED)
  target_link_libraries(miteiru-translate PRIVATE CTranslate2::ctranslate2)
endif()
