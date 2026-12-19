/**
 * Three Reads Protocol Studio — Parser & Tokenizer
 *
 * Pure client-side logic for:
 * - Sentence segmentation & overarching question detection (? + imperative math prompts)
 * - Number & quantity token detection (digits, decimals, fractions, currency, %, ordinals,
 *   numeric compounds like "3-point", and spelled-out English numbers)
 * - 2-second teacher override (per-token hide/show overrides for Read 1 and Read 2)
 * - Clean Present Mode & Print text rendering (collapsing hidden tokens, extra spaces,
 *   and orphaned symbols like $, €, £, %, °)
 */
(function (global) {
  "use strict";

  const IMPERATIVE_VERBS = [
    "find",
    "explain",
    "determine",
    "calculate",
    "show",
    "write",
    "compare",
    "solve",
    "justify",
    "describe",
    "estimate",
    "compute",
    "identify",
    "prove",
    "evaluate",
    "simplify",
    "verify"
  ];

  // Leading optional labels/transitions before an imperative math prompt
  const IMPERATIVE_PREFIX_RE =
    /^(?:(?:part\s+[a-z0-9]+|[a-z0-9]+)\s*[:.)]\s*|["'“‘(\[]\s*|(?:then|next|finally|now|also|after\s+that|be\s+sure\s+to|please)\s*,?\s+)*/i;

  const IMPERATIVE_VERB_RE = new RegExp(
    "^(" + IMPERATIVE_VERBS.join("|") + ")\\b",
    "i"
  );

  // Common abbreviations whose trailing period should NOT split a sentence
  const ABBREVIATIONS = new Set([
    "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "mt", "ave", "blvd", "rd",
    "ft", "in", "yd", "yds", "mi", "lb", "lbs", "oz", "cm", "mm", "km", "ml",
    "hr", "hrs", "min", "mins", "sec", "secs", "no", "vs", "approx", "est",
    "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
    "fig", "eq", "ex", "e.g", "i.e", "a.m", "p.m"
  ]);

  const SPELLED_NUMBERS = new Set([
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
    "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
    "seventeen", "eighteen", "nineteen", "twenty", "thirty", "forty", "fifty",
    "sixty", "seventy", "eighty", "ninety",
    "hundred", "hundreds", "thousand", "thousands", "million", "millions", "billion", "billions",
    "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth",
    "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth",
    "seventeenth", "eighteenth", "nineteenth", "twentieth", "thirtieth", "fortieth",
    "fiftieth", "sixtieth", "seventieth", "eightieth", "ninetieth",
    "hundredth", "hundredths", "thousandth", "thousandths",
    "half", "halves", "quarter", "quarters", "thirds", "fourths", "fifths", "sixths",
    "sevenths", "eighths", "ninths", "tenths", "twelfths",
    "dozen", "dozens", "twice", "triple", "quadruple", "double"
  ]);

  const ORPHAN_SYMBOL_RE = /^[$€£¥¢%#°±×÷=+−–—]+$/;

  const NUMERIC_CORE_RE = new RegExp(
    "^(?:" +
      "[+-]?[$€£¥¢#]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?(?:\\/\\d+(?:\\.\\d+)?)?[%°¢]?" +
      "|" +
      "[+-]?[$€£¥¢]?\\.\\d+[%°¢]?" +
      "|" +
      "\\d+:\\d+" +
      "|" +
      "\\d+(?:st|nd|rd|th)" +
      "|" +
      "\\d+(?:\\.\\d+)?-[a-zA-Z]+" +
    ")$",
    "i"
  );

  function isSpelledNumberWord(word) {
    const clean = word.toLowerCase().replace(/^['’]+|['’]+$/g, "");
    if (!clean) return false;
    if (SPELLED_NUMBERS.has(clean)) return true;

    // Handle hyphenated spelled-out numbers like "twenty-four", "three-fourths", "one-half"
    if (clean.includes("-")) {
      const parts = clean.split("-").filter(Boolean);
      if (parts.length >= 2 && parts.every((part) => SPELLED_NUMBERS.has(part))) {
        return true;
      }
    }
    return false;
  }

  function isNumberCore(core) {
    if (!core) return false;
    if (NUMERIC_CORE_RE.test(core)) return true;
    if (isSpelledNumberWord(core)) return true;
    return false;
  }

  /**
   * Detect whether a sentence is an overarching question or imperative math prompt.
   */
  function isQuestionSentence(sentenceText) {
    const trimmed = sentenceText.trim();
    if (!trimmed) return false;

    // 1. Ends with a question mark (allowing trailing quotes/brackets)
    if (/\?["'”’)\]]*$/.test(trimmed)) {
      return true;
    }

    // 2. Starts with an imperative math prompt verb (allowing prefixes like "Part A:", "Then,")
    const stripped = trimmed.replace(IMPERATIVE_PREFIX_RE, "");
    if (IMPERATIVE_VERB_RE.test(stripped)) {
      return true;
    }

    return false;
  }

  /**
   * Split a single paragraph string into sentences while preserving decimals and abbreviations.
   */
  function splitSentences(paragraph) {
    const sentences = [];
    let current = "";
    const len = paragraph.length;

    for (let i = 0; i < len; i++) {
      const ch = paragraph[i];
      current += ch;

      if (ch === "." || ch === "?" || ch === "!") {
        // Consume consecutive punctuation or closing quotes/brackets
        while (i + 1 < len && /[.!?"'”’)\]]/.test(paragraph[i + 1])) {
          i++;
          current += paragraph[i];
        }

        const nextChar = i + 1 < len ? paragraph[i + 1] : "";
        const isAtEnd = i + 1 >= len;

        if (ch === ".") {
          // Do not split decimal numbers like 3.5 or .75
          if (/\d/.test(nextChar)) {
            continue;
          }

          // Do not split common abbreviations like "Mr.", "ft.", "a.m."
          const wordBeforeDot = current.slice(0, -1).match(/([A-Za-z.]+)$/);
          if (wordBeforeDot) {
            const candidate = wordBeforeDot[1].toLowerCase().replace(/^\.+/, "");
            if (ABBREVIATIONS.has(candidate)) {
              continue;
            }
          }
        }

        if (isAtEnd || /\s/.test(nextChar)) {
          sentences.push(current.trim());
          current = "";
          // Skip following spaces so next sentence starts clean
          while (i + 1 < len && paragraph[i + 1] === " ") {
            i++;
          }
        }
      }
    }

    if (current.trim()) {
      sentences.push(current.trim());
    }

    return sentences;
  }

  /**
   * Split raw token into { leadingPunct, core, trailingPunct } so punctuation stays clean
   * while currency ($4.50) and percent (25%) remain attached to numeric tokens.
   */
  function peelPunctuation(raw) {
    let leadingPunct = "";
    let core = raw;
    let trailingPunct = "";

    // Leading brackets / quotes (never peel currency symbols when followed by a digit or dot+digit)
    const leadMatch = core.match(/^([("'“‘\[{]+)(.*)$/);
    if (leadMatch) {
      leadingPunct = leadMatch[1];
      core = leadMatch[2];
    }

    // Trailing punctuation (keep % or ° or ¢ attached to a number)
    while (core.length > 0) {
      const lastChar = core[core.length - 1];
      if (/[.,;:!?"'”’)\]}]/.test(lastChar)) {
        // Keep trailing period if part of decimal like "3."? Rare, peel normal sentence punct
        trailingPunct = lastChar + trailingPunct;
        core = core.slice(0, -1);
      } else {
        break;
      }
    }

    return { leadingPunct, core, trailingPunct };
  }

  /**
   * Parse problem text into structured tokens for Read 1, Read 2, and Read 3.
   */
  function parseProblem(rawText) {
    const normalized = (rawText || "").replace(/\r\n/g, "\n").trim();
    if (!normalized) {
      return {
        rawText: "",
        sentences: [],
        tokens: [],
        hasQuestion: false,
        numberCount: 0
      };
    }

    const paragraphs = normalized.split(/\n+/);
    const sentences = [];
    const tokens = [];
    let tokenId = 0;
    let sentenceIndex = 0;
    let hasQuestion = false;
    let numberCount = 0;

    paragraphs.forEach((paragraph, pIdx) => {
      const trimmedPara = paragraph.trim();
      if (!trimmedPara) return;

      if (pIdx > 0 && tokens.length > 0) {
        tokens.push({
          id: tokenId++,
          type: "newline",
          text: "\n",
          sentenceIndex: -1,
          isQuestion: false,
          isNumber: false
        });
      }

      const paraSentences = splitSentences(trimmedPara);
      paraSentences.forEach((sentenceText) => {
        const isQ = isQuestionSentence(sentenceText);
        if (isQ) hasQuestion = true;

        const sentenceObj = {
          index: sentenceIndex,
          text: sentenceText,
          isQuestion: isQ,
          paragraphIndex: pIdx
        };
        sentences.push(sentenceObj);

        const rawWords = sentenceText.split(/\s+/).filter(Boolean);
        const sentenceTokenStart = tokens.length;

        rawWords.forEach((rawWord, wIdx) => {
          const { leadingPunct, core, trailingPunct } = peelPunctuation(rawWord);
          const isNum = isNumberCore(core);
          const isOrphanSymbol = !isNum && ORPHAN_SYMBOL_RE.test(core || rawWord);

          if (isNum) numberCount++;

          tokens.push({
            id: tokenId++,
            type: "word",
            text: rawWord,
            leadingPunct,
            core: core || rawWord,
            trailingPunct,
            sentenceIndex,
            wordIndexInSentence: wIdx,
            isQuestion: isQ,
            isNumber: isNum,
            isOrphanSymbol,
            defaultHiddenRead1: isQ || isNum,
            defaultHiddenRead2: isQ
          });
        });

        // Second pass within this sentence:
        // 1) Mark standalone currency/percent/degree symbols adjacent to numbers (e.g. "$ 45.50" or "25 %")
        // 2) Mark connector words ("and", "and a") sandwiched between two number tokens (e.g., "two hundred and fifty", "three and a half")
        const sentenceEnd = tokens.length;
        for (let i = sentenceTokenStart; i < sentenceEnd; i++) {
          const tok = tokens[i];
          if (tok.type !== "word") continue;

          if (tok.isOrphanSymbol) {
            const prev = i > sentenceTokenStart ? tokens[i - 1] : null;
            const next = i + 1 < sentenceEnd ? tokens[i + 1] : null;
            if ((prev && prev.isNumber) || (next && next.isNumber)) {
              tok.isNumber = true;
              tok.defaultHiddenRead1 = true;
            }
          }

          const lower = tok.core.toLowerCase();
          if (lower === "and") {
            const prev = i > sentenceTokenStart ? tokens[i - 1] : null;
            const next = i + 1 < sentenceEnd ? tokens[i + 1] : null;
            const next2 = i + 2 < sentenceEnd ? tokens[i + 2] : null;

            if (prev && prev.isNumber && next && next.isNumber) {
              tok.defaultHiddenRead1 = true;
            } else if (
              prev &&
              prev.isNumber &&
              next &&
              next.core.toLowerCase() === "a" &&
              next2 &&
              next2.isNumber
            ) {
              tok.defaultHiddenRead1 = true;
              next.defaultHiddenRead1 = true;
            }
          }
        }

        sentenceIndex++;
      });
    });

    return {
      rawText: normalized,
      sentences,
      tokens,
      hasQuestion,
      numberCount
    };
  }

  /**
   * Determine whether a specific token is hidden in Read 1 or Read 2 given teacher overrides.
   * overrides is a map: { [tokenId]: boolean } where true = hidden, false = visible.
   */
  function isTokenHidden(token, readNum, overrides) {
    if (token.type !== "word") return false;
    if (readNum === 3) return false;
    if (overrides && Object.prototype.hasOwnProperty.call(overrides, token.id)) {
      return Boolean(overrides[token.id]);
    }
    return readNum === 1 ? Boolean(token.defaultHiddenRead1) : Boolean(token.defaultHiddenRead2);
  }

  /**
   * Collapse hidden tokens cleanly for Present Mode and Print output.
   * Removes extra spaces, orphaned symbols ($, €, £, %, °, etc.), empty brackets,
   * and dangling punctuation, while capitalizing a sentence if its first word was hidden.
   */
  function renderCleanText(parsed, readNum, overrides) {
    if (!parsed || !parsed.tokens || parsed.tokens.length === 0) return "";
    if (readNum === 3) return parsed.rawText;

    // Group tokens by paragraph (split on newline tokens), then by sentenceIndex
    const paragraphs = [[]];
    parsed.tokens.forEach((tok) => {
      if (tok.type === "newline") {
        paragraphs.push([]);
      } else {
        paragraphs[paragraphs.length - 1].push(tok);
      }
    });

    const renderedParagraphs = paragraphs
      .map((paraTokens) => {
        // Group paragraph tokens by sentenceIndex
        const sentenceMap = new Map();
        paraTokens.forEach((tok) => {
          if (!sentenceMap.has(tok.sentenceIndex)) {
            sentenceMap.set(tok.sentenceIndex, []);
          }
          sentenceMap.get(tok.sentenceIndex).push(tok);
        });

        const renderedSentences = [];
        sentenceMap.forEach((sTokens) => {
          const totalWords = sTokens.length;
          if (totalWords === 0) return;

          // Identify visible tokens, dropping orphaned symbol-only tokens next to hidden tokens
          const hiddenFlags = sTokens.map((t) => isTokenHidden(t, readNum, overrides));

          // Check if entire sentence is hidden
          if (hiddenFlags.every(Boolean)) {
            return;
          }

          // Preserve sentence's final terminal punctuation if the last word was hidden
          // (e.g., "She baked 12." -> if "12" is hidden, keep "." on "baked")
          const lastToken = sTokens[sTokens.length - 1];
          const sentenceTerminalPunct =
            hiddenFlags[sTokens.length - 1] && /[.!?]$/.test(lastToken.trailingPunct)
              ? lastToken.trailingPunct.match(/[.!?]+$/)[0]
              : "";

          const firstWordWasHidden = hiddenFlags[0];
          const keptPieces = [];

          for (let i = 0; i < sTokens.length; i++) {
            const tok = sTokens[i];
            if (hiddenFlags[i]) continue;

            // Skip standalone orphaned symbols ($, %, °, etc.) when adjacent to a hidden token
            const prevHidden = i > 0 && hiddenFlags[i - 1];
            const nextHidden = i + 1 < sTokens.length && hiddenFlags[i + 1];
            if (tok.isOrphanSymbol && (prevHidden || nextHidden)) {
              continue;
            }

            let piece = tok.text;

            // Strip orphaned leading/trailing symbols left dangling by partial edits
            if (prevHidden) {
              piece = piece.replace(/^[$€£¥¢%°]+(?=\s|$)/, "");
            }
            if (nextHidden) {
              piece = piece.replace(/(?:^|\s)[$€£¥¢%°]+$/, "");
            }

            // If this visible token had a leading quote/paren and the previous was hidden,
            // keep it unless it's empty after cleanup
            if (piece.trim()) {
              keptPieces.push(piece);
            }
          }

          if (keptPieces.length === 0) return;

          let sentenceStr = keptPieces.join(" ");

          // Clean up spacing & orphaned punctuation artifacts
          sentenceStr = sentenceStr
            // Remove empty parentheses or brackets
            .replace(/\(\s*\)|\[\s*\]/g, "")
            // Collapse spaces before punctuation
            .replace(/\s+([.,;:!?)\]}])/g, "$1")
            // Collapse spaces right after opening brackets/quotes
            .replace(/([(\[{“‘])\s+/g, "$1")
            // Collapse duplicate commas or comma-before-period (e.g. " , ." -> ".")
            .replace(/,\s*([.,;:!?])/g, "$1")
            .replace(/,\s*,+/g, ",")
            // Remove leading stray punctuation at start of sentence
            .replace(/^[,;:\-–—]+\s*/, "")
            // Collapse multiple spaces
            .replace(/\s{2,}/g, " ")
            .trim();

          if (!sentenceStr) return;

          // Restore terminal punctuation if the last word was hidden and sentence lacks it
          if (sentenceTerminalPunct && !/[.!?]["'”’)\]]*$/.test(sentenceStr)) {
            sentenceStr = sentenceStr.replace(/[,;:]+$/, "") + sentenceTerminalPunct;
          }

          // Gently capitalize the first visible letter if the original first word was hidden
          if (firstWordWasHidden) {
            sentenceStr = sentenceStr.replace(
              /^([^A-Za-z]*)([a-z])/,
              (_, lead, letter) => lead + letter.toUpperCase()
            );
          }

          renderedSentences.push(sentenceStr);
        });

        return renderedSentences.join(" ").trim();
      })
      .filter(Boolean);

    return renderedParagraphs.join("\n\n");
  }

  /**
   * Extract candidate vocabulary words from the problem text (deduplicated, non-trivial words)
   * to power quick one-click suggestions in the Read 1 Vocabulary Spotlight.
   */
  function extractVocabularyCandidates(parsed) {
    if (!parsed || !parsed.tokens) return [];
    const STOP_WORDS = new Set([
      "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for", "of",
      "with", "by", "from", "up", "about", "into", "over", "after", "is", "are",
      "was", "were", "be", "been", "being", "have", "has", "had", "do", "does",
      "did", "will", "would", "shall", "should", "can", "could", "may", "might",
      "he", "she", "it", "they", "we", "you", "i", "his", "her", "its", "their",
      "our", "your", "my", "him", "them", "us", "me", "there", "here", "this",
      "that", "these", "those", "how", "what", "when", "where", "who", "why",
      "many", "much", "more", "most", "some", "any", "all", "each", "every",
      "than", "then", "so", "if", "not", "no", "yes", "as", "out", "off"
    ]);

    const seen = new Set();
    const candidates = [];

    parsed.tokens.forEach((tok) => {
      if (tok.type !== "word" || tok.isNumber || tok.isOrphanSymbol) return;
      const clean = tok.core.replace(/^['’]+|['’]+$/g, "");
      const lower = clean.toLowerCase();
      if (clean.length < 3 || STOP_WORDS.has(lower) || seen.has(lower)) return;
      seen.add(lower);
      candidates.push(clean);
    });

    return candidates;
  }

  global.ThreeReadsParser = Object.freeze({
    parseProblem,
    isQuestionSentence,
    isTokenHidden,
    renderCleanText,
    extractVocabularyCandidates,
    IMPERATIVE_VERBS
  });
})(window);
