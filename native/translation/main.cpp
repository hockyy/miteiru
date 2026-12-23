#include <ctranslate2/translator.h>
#include <sentencepiece_processor.h>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <cstdlib>
#include <iostream>
#include <sstream>
#include <string_view>
#include <thread>

using nlohmann::json;

namespace {
void check(const sentencepiece::util::Status& status) {
  if (!status.ok()) throw std::runtime_error(status.ToString());
}

// Remove token spacing around Han text. Only widen punctuation following that
// text so embedded English, initials, times and decimal numbers stay intact.
std::string format_chinese(const std::string& text) {
  std::string output;
  bool after_wide = false;
  for (size_t i = 0; i < text.size(); ++i) {
    const auto c = static_cast<unsigned char>(text[i]);
    if (c == ' ' && (after_wide || (i + 1 < text.size() && static_cast<unsigned char>(text[i + 1]) >= 0xe3))) continue;
    if (after_wide) {
      switch (c) {
        case ',': output += "，"; continue;
        case '.': output += "。"; continue;
        case '?': output += "？"; continue;
        case '!': output += "！"; continue;
      }
    }
    // Track the leading byte of each UTF-8 character, including non-BMP Han.
    if ((c & 0xc0) != 0x80) after_wide = c >= 0xe3;
    output += text[i];
  }
  return output;
}

class Translator {
  sentencepiece::SentencePieceProcessor source, target;
  ctranslate2::Translator model;
  size_t beam;
  const std::string language_token;

public:
  Translator(size_t threads, size_t beam, const std::string& language_token)
      : model("model", ctranslate2::Device::CPU, ctranslate2::ComputeType::INT8,
              {0}, false, {threads}), beam(beam), language_token(language_token) {
    // FuguMT shares the same SentencePiece vocabulary in both directions.
    check(source.Load("model/source.spm"));
    if (!language_token.empty()) check(target.Load("model/target.spm"));
  }

  std::string translate(const std::string& text) {
    if (text.size() > 2000 || text.find('\0') != std::string::npos)
      throw std::invalid_argument("Enter an English sentence of up to 500 characters.");
    std::istringstream input(text);
    std::vector<std::vector<std::string>> batch;
    size_t pieces = 0;
    for (std::string line; std::getline(input, line);) {
      std::vector<std::string> tokens;
      check(source.Encode(line, &tokens));
      if (tokens.empty()) continue;
      // OPUS-MT needs a single language token before each encoded source line.
      if (!language_token.empty()) tokens.insert(tokens.begin(), language_token);
      tokens.emplace_back("</s>");  // Marian export has add_source_eos=false.
      pieces += tokens.size();
      if (tokens.size() > 512) throw std::invalid_argument("Try a shorter sentence.");
      batch.emplace_back(std::move(tokens));
    }
    if (batch.empty()) throw std::invalid_argument("Enter an English sentence.");

    ctranslate2::TranslationOptions options;
    options.beam_size = pieces > 128 ? 1 : beam;
    options.max_input_length = 512;
    options.max_decoding_length = 256;
    options.return_end_token = true;
    options.no_repeat_ngram_size = 8;
    std::string translation;
    for (auto& result : model.translate_batch(batch, options, 8)) {
      auto& tokens = result.hypotheses.at(0);
      if (tokens.empty() || tokens.back() != "</s>")
        throw std::runtime_error("The translation was cut short. Try a shorter sentence.");
      tokens.pop_back();
      std::string line;
      check((language_token.empty() ? source : target).Decode(tokens, &line));
      if (!language_token.empty()) line = format_chinese(line);
      if (line.empty()) throw std::runtime_error("The model returned an empty translation.");
      if (!translation.empty()) translation += '\n';
      translation += line;
    }
    return translation;
  }
};
}  // namespace

int main(int argc, char** argv) {
  // MKL weight packing reserves hundreds of MB for a small gain on short sentences.
#ifdef _WIN32
  _putenv_s("CT2_PACKED_GEMM", "0");
  _putenv_s("CUDA_VISIBLE_DEVICES", "-1");
#else
  setenv("CT2_PACKED_GEMM", "0", 1);
  setenv("CUDA_VISIBLE_DEVICES", "-1", 1);
#endif
  std::ios::sync_with_stdio(false);
  std::cin.tie(nullptr);
  try {
    // miteiru-translate [--yue | --zh-CN | --zh-TW] [threads [beam]]
    const std::string_view flag = argc > 1 ? argv[1] : "";
    std::string language_token;
    if (flag == "--yue") language_token = ">>yue_Hant<<";
    else if (flag == "--zh-CN") language_token = ">>cmn_Hans<<";
    else if (flag == "--zh-TW") language_token = ">>cmn_Hant<<";
    else if (flag.substr(0, 2) == "--") throw std::invalid_argument("Unknown translation language.");
    const int first = language_token.empty() ? 1 : 2;
    const auto threads = argc > first ? std::stoul(argv[first])
                                      : std::clamp(std::thread::hardware_concurrency(), 1u, 6u);
    const auto beam = argc > first + 1 ? std::stoul(argv[first + 1]) : 4;
    if (!threads || threads > 32 || !beam || beam > 16) return 2;
    Translator translator(threads, beam, language_token);
    for (std::string line; std::getline(std::cin, line);) {
      json reply;
      try {
        const auto request = json::parse(line);
        reply["translation"] = translator.translate(request.at("text").get<std::string>());
      } catch (const std::exception& error) {
        reply = {{"error", error.what()}};
      }
      std::cout << reply.dump(-1, ' ', false, json::error_handler_t::replace) << std::endl;
    }
    return 0;
  } catch (const std::exception& error) {
    std::cerr << error.what() << std::endl;
    return 1;
  }
}
