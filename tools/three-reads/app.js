/**
 * Three Reads Protocol Studio — Application Controller
 *
 * Manages:
 * - Prep Mode (4 import methods, live 3-read parser, 2-second click-token overrides,
 *   direct inline edits, custom guiding prompts, and last-5 localStorage persistence)
 * - Present Mode (smartboard canvas, keyboard arrow nav, fullscreen, font scale,
 *   Think Time countdown timer, Visible Thinking board, and Read 1 Vocabulary Spotlight)
 * - Print Student Sheet (1-page graphic organizer with optional hidden-question toggle)
 */
(function () {
  "use strict";

  const Parser = window.ThreeReadsParser;
  const Importers = window.ThreeReadsImporters;

  const STORAGE_KEY = "scmath_three_reads_v1";
  const MAX_RECENT_TASKS = 5;

  const EXAMPLE_PROBLEM =
    "A chef arranges 4 rows of 3 red peppers on a tray. He adds 2 more rows of 3 yellow peppers. How many peppers are there altogether?";

  const DEFAULT_PROMPTS = {
    1: "What is this situation about?",
    2: "What are the quantities and units?",
    3: "What strategies could we use to solve the problem?"
  };

  const READ_META = {
    1: { pill: "Read 1", pillClass: "read-pill--1", subtitle: "Reading Comprehension" },
    2: { pill: "Read 2", pillClass: "read-pill--2", subtitle: "Number Sense · Quantities & Units" },
    3: { pill: "Read 3", pillClass: "read-pill--3", subtitle: "Strategies & Concepts" }
  };

  function createEmptyTask(rawText) {
    return {
      id: "task_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
      updatedAt: Date.now(),
      rawText: rawText || "",
      overrides: { 1: {}, 2: {} },
      editMode: { 1: "tokens", 2: "tokens" },
      customText: { 1: null, 2: null, 3: null },
      prompts: { ...DEFAULT_PROMPTS },
      vocab: [], // Array of { term, cue }
      thinking: { 1: [], 2: [], 3: [] },
      hideQuestionOnPrint: false
    };
  }

  // Application state
  let recentTasks = [];
  let currentTask = createEmptyTask("");
  let parsedProblem = Parser.parseProblem("");

  let isPresenting = false;
  let activePresentRead = 1;
  let presentFontScale = 1;
  let isVocabOpen = false;
  let isThinkingOpen = false;

  const TIMER_MODES = {
    think: { badge: "Think Time", badgeClass: "timer-mode-badge--think", toast: "Think time complete!" },
    partner: { badge: "Partner Talk", badgeClass: "timer-mode-badge--partner", toast: "Partner talk time complete!" },
    share: { badge: "Class Share", badgeClass: "timer-mode-badge--share", toast: "Share time complete!" }
  };

  // Classroom Timer state
  let timerDuration = 60;
  let timerRemaining = 60;
  let timerIntervalId = null;
  let activeTimerMode = null; // null | "think" | "partner" | "share"

  // Trim modal state
  let pendingTrimFullText = "";

  // DOM References
  const dom = {
    // Header & Prep
    headerPrintBtn: document.getElementById("header-print-btn"),
    headerPresentBtn: document.getElementById("header-present-btn"),
    recentSection: document.getElementById("recent-tasks-section"),
    recentList: document.getElementById("recent-tasks-list"),

    dropZone: document.getElementById("drop-zone"),
    problemInput: document.getElementById("problem-input"),
    loadExampleBtn: document.getElementById("load-example-btn"),
    clearProblemBtn: document.getElementById("clear-problem-btn"),
    driveImportBtn: document.getElementById("drive-import-btn"),
    imageUploadBtn: document.getElementById("image-upload-btn"),
    imageFileInput: document.getElementById("image-file-input"),
    localFileBtn: document.getElementById("local-file-btn"),
    localFileInput: document.getElementById("local-file-input"),

    importProgress: document.getElementById("import-progress"),
    importProgressLabel: document.getElementById("import-progress-label"),
    importProgressPct: document.getElementById("import-progress-pct"),
    importProgressBar: document.getElementById("import-progress-bar"),

    emptyReadsState: document.getElementById("empty-reads-state"),
    readsGrid: document.getElementById("reads-grid"),

    r1TokenEditor: document.getElementById("r1-token-editor"),
    r1TextEditor: document.getElementById("r1-text-editor"),
    r1CleanPreview: document.getElementById("r1-clean-preview"),
    r1PromptInput: document.getElementById("r1-prompt-input"),
    r1ResetBtn: document.getElementById("r1-reset-btn"),
    r1ModeTokensBtn: document.getElementById("r1-mode-tokens"),
    r1ModeTextBtn: document.getElementById("r1-mode-text"),

    r2TokenEditor: document.getElementById("r2-token-editor"),
    r2TextEditor: document.getElementById("r2-text-editor"),
    r2CleanPreview: document.getElementById("r2-clean-preview"),
    r2PromptInput: document.getElementById("r2-prompt-input"),
    r2ResetBtn: document.getElementById("r2-reset-btn"),
    r2ModeTokensBtn: document.getElementById("r2-mode-tokens"),
    r2ModeTextBtn: document.getElementById("r2-mode-text"),

    r3TextEditor: document.getElementById("r3-text-editor"),
    r3PromptInput: document.getElementById("r3-prompt-input"),
    r3ResetBtn: document.getElementById("r3-reset-btn"),

    printHideQuestionToggle: document.getElementById("print-hide-question-toggle"),
    prepPrintBtn: document.getElementById("prep-print-btn"),
    prepPresentBtn: document.getElementById("prep-present-btn"),

    // Present Mode
    presentView: document.getElementById("present-view"),
    exitPresentBtn: document.getElementById("exit-present-btn"),
    presentSteps: Array.from(document.querySelectorAll("[data-present-read]")),
    fontDecBtn: document.getElementById("font-dec-btn"),
    fontIncBtn: document.getElementById("font-inc-btn"),
    toggleVocabBtn: document.getElementById("toggle-vocab-btn"),
    toggleThinkingBtn: document.getElementById("toggle-thinking-btn"),
    fullscreenBtn: document.getElementById("fullscreen-btn"),

    presentReadPill: document.getElementById("present-read-pill"),
    presentReadSubtitle: document.getElementById("present-read-subtitle"),
    presentGuidingPrompt: document.getElementById("present-guiding-prompt"),
    presentProblemText: document.getElementById("present-problem-text"),
    presentPrevBtn: document.getElementById("present-prev-btn"),
    presentNextBtn: document.getElementById("present-next-btn"),

    // Vocab Spotlight
    vocabSpotlight: document.getElementById("vocab-spotlight"),
    closeVocabBtn: document.getElementById("close-vocab-btn"),
    vocabSelectedList: document.getElementById("vocab-selected-list"),
    vocabCandidates: document.getElementById("vocab-candidates"),
    vocabCustomForm: document.getElementById("vocab-custom-form"),
    vocabTermInput: document.getElementById("vocab-term-input"),
    vocabCueInput: document.getElementById("vocab-cue-input"),

    // Visible Thinking Panel
    thinkingPanel: document.getElementById("thinking-panel"),
    closeThinkingBtn: document.getElementById("close-thinking-btn"),
    thinkingGroups: Array.from(document.querySelectorAll("[data-thinking-read]")),
    thinkingLists: {
      1: document.getElementById("thinking-list-1"),
      2: document.getElementById("thinking-list-2"),
      3: document.getElementById("thinking-list-3")
    },
    thinkingForms: Array.from(document.querySelectorAll("[data-thinking-form]")),

    // Classroom Timer
    thinkTimer: document.getElementById("think-timer"),
    timerLabel: document.getElementById("timer-label"),
    timerModeBadge: document.getElementById("timer-mode-badge"),
    timerModePills: Array.from(document.querySelectorAll("[data-timer-mode]")),
    timerPresets: Array.from(document.querySelectorAll(".timer-preset")),
    timerDisplay: document.getElementById("timer-display"),
    timerProgressFill: document.getElementById("timer-progress-fill"),
    timerToggleBtn: document.getElementById("timer-toggle-btn"),
    timerResetBtn: document.getElementById("timer-reset-btn"),

    // Print Sheet
    printTaskText: document.getElementById("print-task-text"),
    printQuestionHiddenNote: document.getElementById("print-question-hidden-note"),
    printR1Prompt: document.getElementById("print-r1-prompt"),
    printR2Prompt: document.getElementById("print-r2-prompt"),
    printR3Prompt: document.getElementById("print-r3-prompt"),

    // Modals & Toasts
    drivePendingModal: document.getElementById("drive-pending-modal"),
    trimModal: document.getElementById("trim-modal"),
    trimModalSource: document.getElementById("trim-modal-source"),
    trimSectionsList: document.getElementById("trim-sections-list"),
    trimTextarea: document.getElementById("trim-textarea"),
    trimUseAllBtn: document.getElementById("trim-use-all-btn"),
    trimApplyBtn: document.getElementById("trim-apply-btn"),
    toastRegion: document.getElementById("toast-region")
  };

  /* =========================================================================
     Utilities & Persistence (Last 5 Tasks in localStorage)
     ========================================================================= */

  function showToast(message) {
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;
    dom.toastRegion.appendChild(toast);
    window.setTimeout(() => {
      toast.remove();
    }, 3400);
  }

  function loadStorage() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.recentTasks)) {
        recentTasks = parsed.recentTasks.slice(0, MAX_RECENT_TASKS);
      }
      if (recentTasks.length > 0) {
        currentTask = normalizeTask(recentTasks[0]);
      }
    } catch (_err) {
      recentTasks = [];
    }
  }

  function normalizeTask(task) {
    const base = createEmptyTask(task && task.rawText ? task.rawText : "");
    return {
      ...base,
      ...task,
      overrides: {
        1: (task && task.overrides && task.overrides[1]) || {},
        2: (task && task.overrides && task.overrides[2]) || {}
      },
      editMode: {
        1: (task && task.editMode && task.editMode[1]) || "tokens",
        2: (task && task.editMode && task.editMode[2]) || "tokens"
      },
      customText: {
        1: task && task.customText ? task.customText[1] : null,
        2: task && task.customText ? task.customText[2] : null,
        3: task && task.customText ? task.customText[3] : null
      },
      prompts: {
        ...DEFAULT_PROMPTS,
        ...((task && task.prompts) || {})
      },
      vocab: Array.isArray(task && task.vocab) ? task.vocab : [],
      thinking: {
        1: (task && task.thinking && Array.isArray(task.thinking[1]) && task.thinking[1]) || [],
        2: (task && task.thinking && Array.isArray(task.thinking[2]) && task.thinking[2]) || [],
        3: (task && task.thinking && Array.isArray(task.thinking[3]) && task.thinking[3]) || []
      },
      hideQuestionOnPrint: Boolean(task && task.hideQuestionOnPrint)
    };
  }

  function persistCurrentTask() {
    const trimmed = (currentTask.rawText || "").trim();
    if (!trimmed) {
      saveStoragePayload();
      renderRecentTasks();
      return;
    }

    currentTask.updatedAt = Date.now();
    const existingIdx = recentTasks.findIndex((t) => t.id === currentTask.id);
    if (existingIdx !== -1) {
      recentTasks.splice(existingIdx, 1);
    }
    recentTasks.unshift(JSON.parse(JSON.stringify(currentTask)));
    if (recentTasks.length > MAX_RECENT_TASKS) {
      recentTasks = recentTasks.slice(0, MAX_RECENT_TASKS);
    }
    saveStoragePayload();
    renderRecentTasks();
  }

  function saveStoragePayload() {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ recentTasks: recentTasks.slice(0, MAX_RECENT_TASKS) })
      );
    } catch (_err) {
      // Ignore quota or private-browsing storage errors gracefully
    }
  }

  function renderRecentTasks() {
    if (recentTasks.length === 0) {
      dom.recentSection.hidden = true;
      dom.recentList.innerHTML = "";
      return;
    }

    dom.recentSection.hidden = false;
    dom.recentList.innerHTML = "";

    recentTasks.forEach((task) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "recent-chip" + (task.id === currentTask.id ? " is-current" : "");
      btn.title = task.rawText;

      const label = document.createElement("span");
      label.className = "recent-chip__text";
      const snippet = (task.rawText || "").replace(/\s+/g, " ").trim();
      label.textContent = snippet.length > 44 ? snippet.slice(0, 44) + "…" : snippet;

      btn.appendChild(label);
      btn.addEventListener("click", () => {
        currentTask = normalizeTask(JSON.parse(JSON.stringify(task)));
        parsedProblem = Parser.parseProblem(currentTask.rawText);
        syncAllViews();
        showToast("Loaded saved task.");
      });
      dom.recentList.appendChild(btn);
    });
  }

  /* =========================================================================
     Read Text Resolution (Used by Prep Preview, Present Mode & Print)
     ========================================================================= */

  function getResolvedReadText(readNum) {
    if (readNum === 1 || readNum === 2) {
      if (currentTask.editMode[readNum] === "text" && currentTask.customText[readNum] !== null) {
        return currentTask.customText[readNum];
      }
      return Parser.renderCleanText(parsedProblem, readNum, currentTask.overrides[readNum]);
    }
    if (currentTask.customText[3] !== null) {
      return currentTask.customText[3];
    }
    return parsedProblem.rawText;
  }

  function hasReadCustomizations(readNum) {
    if (readNum === 1 || readNum === 2) {
      const hasTokenOverrides = Object.keys(currentTask.overrides[readNum] || {}).length > 0;
      const hasCustomText = currentTask.customText[readNum] !== null;
      return hasTokenOverrides || hasCustomText;
    }
    return currentTask.customText[3] !== null && currentTask.customText[3] !== parsedProblem.rawText;
  }

  /* =========================================================================
     Prep Mode Rendering
     ========================================================================= */

  function renderTokenEditor(readNum, containerEl) {
    containerEl.innerHTML = "";
    const overrides = currentTask.overrides[readNum] || {};

    parsedProblem.tokens.forEach((tok) => {
      if (tok.type === "newline") {
        const br = document.createElement("span");
        br.className = "token-break";
        br.setAttribute("aria-hidden", "true");
        containerEl.appendChild(br);
        return;
      }

      const hidden = Parser.isTokenHidden(tok, readNum, overrides);
      const isOverridden = Object.prototype.hasOwnProperty.call(overrides, tok.id);

      const chip = document.createElement("button");
      chip.type = "button";
      chip.className =
        "token-chip" +
        (hidden ? " is-hidden" : "") +
        (isOverridden ? " is-overridden" : "");
      chip.textContent = tok.text;
      chip.dataset.tokenId = String(tok.id);
      chip.dataset.readNum = String(readNum);
      chip.setAttribute("aria-pressed", hidden ? "true" : "false");
      chip.title = hidden
        ? `Hidden in Read ${readNum} — click to reveal`
        : `Visible in Read ${readNum} — click to hide`;

      chip.addEventListener("click", () => {
        toggleTokenOverride(readNum, tok);
      });

      containerEl.appendChild(chip);
    });
  }

  function toggleTokenOverride(readNum, tok) {
    const overrides = currentTask.overrides[readNum];
    const currentlyHidden = Parser.isTokenHidden(tok, readNum, overrides);
    const defaultHidden = readNum === 1 ? tok.defaultHiddenRead1 : tok.defaultHiddenRead2;
    const nextHidden = !currentlyHidden;

    if (nextHidden === defaultHidden) {
      delete overrides[tok.id];
    } else {
      overrides[tok.id] = nextHidden;
    }

    // Keep text editor synced if user isn't in custom text mode
    currentTask.editMode[readNum] = "tokens";
    currentTask.customText[readNum] = null;

    renderReadCard(readNum);
    renderPrintSheet();
    if (isPresenting) renderPresentStage();
    persistCurrentTask();
  }

  function renderReadCard(readNum) {
    if (readNum === 1 || readNum === 2) {
      const tokenEl = readNum === 1 ? dom.r1TokenEditor : dom.r2TokenEditor;
      const textEl = readNum === 1 ? dom.r1TextEditor : dom.r2TextEditor;
      const previewEl = readNum === 1 ? dom.r1CleanPreview : dom.r2CleanPreview;
      const promptEl = readNum === 1 ? dom.r1PromptInput : dom.r2PromptInput;
      const resetBtn = readNum === 1 ? dom.r1ResetBtn : dom.r2ResetBtn;
      const modeTokensBtn = readNum === 1 ? dom.r1ModeTokensBtn : dom.r2ModeTokensBtn;
      const modeTextBtn = readNum === 1 ? dom.r1ModeTextBtn : dom.r2ModeTextBtn;

      const mode = currentTask.editMode[readNum] || "tokens";
      const resolved = getResolvedReadText(readNum);

      promptEl.value = currentTask.prompts[readNum];
      modeTokensBtn.classList.toggle("is-active", mode === "tokens");
      modeTextBtn.classList.toggle("is-active", mode === "text");

      if (mode === "tokens") {
        tokenEl.hidden = false;
        textEl.hidden = true;
        renderTokenEditor(readNum, tokenEl);
      } else {
        tokenEl.hidden = true;
        textEl.hidden = false;
        if (textEl.value !== resolved) {
          textEl.value = resolved;
        }
      }

      previewEl.textContent = resolved || "(No visible text — click words above to reveal)";
      resetBtn.hidden = !hasReadCustomizations(readNum);
    } else {
      dom.r3PromptInput.value = currentTask.prompts[3];
      const resolved3 = getResolvedReadText(3);
      if (dom.r3TextEditor.value !== resolved3) {
        dom.r3TextEditor.value = resolved3;
      }
      dom.r3ResetBtn.hidden = !hasReadCustomizations(3);
    }
  }

  function syncAllViews() {
    if (dom.problemInput.value !== currentTask.rawText) {
      dom.problemInput.value = currentTask.rawText;
    }

    const hasText = Boolean(parsedProblem.rawText);
    dom.emptyReadsState.hidden = hasText;
    dom.readsGrid.hidden = !hasText;
    dom.printHideQuestionToggle.checked = Boolean(currentTask.hideQuestionOnPrint);

    dom.headerPresentBtn.disabled = !hasText;
    dom.prepPresentBtn.disabled = !hasText;
    dom.headerPrintBtn.disabled = !hasText;
    dom.prepPrintBtn.disabled = !hasText;

    if (hasText) {
      renderReadCard(1);
      renderReadCard(2);
      renderReadCard(3);
    }

    renderPrintSheet();
    renderRecentTasks();

    if (isPresenting) {
      renderPresentStage();
      renderVocabSpotlight();
      renderThinkingPanel();
    }
  }

  function setNewProblemText(newText, options) {
    const opts = options || {};
    const trimmed = (newText || "").trim();

    if (opts.createFreshTask && currentTask.rawText.trim() && currentTask.rawText.trim() !== trimmed) {
      currentTask = createEmptyTask(newText);
    } else {
      currentTask.rawText = newText;
      currentTask.overrides = { 1: {}, 2: {} };
      currentTask.editMode = { 1: "tokens", 2: "tokens" };
      currentTask.customText = { 1: null, 2: null, 3: null };
    }

    parsedProblem = Parser.parseProblem(currentTask.rawText);
    syncAllViews();
    persistCurrentTask();
  }

  /* =========================================================================
     Print Student Sheet Rendering
     ========================================================================= */

  function renderPrintSheet() {
    const taskText = currentTask.hideQuestionOnPrint
      ? getResolvedReadText(2)
      : getResolvedReadText(3);

    dom.printTaskText.textContent = taskText || "";
    dom.printQuestionHiddenNote.hidden = !currentTask.hideQuestionOnPrint;
    dom.printR1Prompt.textContent = currentTask.prompts[1] || DEFAULT_PROMPTS[1];
    dom.printR2Prompt.textContent = currentTask.prompts[2] || DEFAULT_PROMPTS[2];
    dom.printR3Prompt.textContent = currentTask.prompts[3] || DEFAULT_PROMPTS[3];
  }

  function triggerPrint() {
    if (!parsedProblem.rawText) {
      showToast("Add a math problem first before printing.");
      return;
    }
    renderPrintSheet();
    window.print();
  }

  /* =========================================================================
     Present Mode (Smartboard View)
     ========================================================================= */

  function enterPresentMode(startRead) {
    if (!parsedProblem.rawText) {
      showToast("Load or type a math problem first.");
      return;
    }

    isPresenting = true;
    activePresentRead = startRead || 1;
    document.body.classList.add("is-presenting");
    dom.presentView.hidden = false;

    renderPresentStage();
    renderVocabSpotlight();
    renderThinkingPanel();
    updateTimerUI();
  }

  function exitPresentMode() {
    isPresenting = false;
    pauseTimer();
    document.body.classList.remove("is-presenting");
    dom.presentView.hidden = true;

    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  function setPresentRead(readNum) {
    activePresentRead = Math.max(1, Math.min(3, readNum));
    renderPresentStage();
    renderVocabSpotlight();
    renderThinkingPanel();
  }

  function renderPresentStage() {
    const meta = READ_META[activePresentRead];

    dom.presentReadPill.textContent = meta.pill;
    dom.presentReadPill.className = "read-pill " + meta.pillClass;
    dom.presentReadSubtitle.textContent = meta.subtitle;
    dom.presentGuidingPrompt.textContent =
      currentTask.prompts[activePresentRead] || DEFAULT_PROMPTS[activePresentRead];

    const resolvedText = getResolvedReadText(activePresentRead);
    dom.presentProblemText.textContent =
      resolvedText || "(All words are currently hidden for this read.)";
    dom.presentProblemText.style.setProperty("--present-font-scale", String(presentFontScale));

    dom.presentSteps.forEach((btn) => {
      const r = Number(btn.dataset.presentRead);
      btn.classList.toggle("is-active", r === activePresentRead);
      btn.setAttribute("aria-current", r === activePresentRead ? "step" : "false");
    });

    dom.presentPrevBtn.disabled = activePresentRead === 1;
    if (activePresentRead === 3) {
      dom.presentNextBtn.textContent = "Back to Read 1";
    } else {
      dom.presentNextBtn.innerHTML = `Next: Read ${activePresentRead + 1} <span aria-hidden="true">→</span>`;
    }

    // Vocab spotlight button only applies on Read 1
    dom.toggleVocabBtn.hidden = activePresentRead !== 1;
    dom.toggleVocabBtn.setAttribute("aria-pressed", String(isVocabOpen && activePresentRead === 1));
    dom.toggleThinkingBtn.setAttribute("aria-pressed", String(isThinkingOpen));
  }

  /* =========================================================================
     Vocabulary Spotlight (Read 1)
     ========================================================================= */

  function renderVocabSpotlight() {
    const shouldShow = isPresenting && activePresentRead === 1 && isVocabOpen;
    dom.vocabSpotlight.hidden = !shouldShow;
    dom.toggleVocabBtn.setAttribute("aria-pressed", String(shouldShow));

    const vocabCount = currentTask.vocab.length;
    dom.toggleVocabBtn.textContent =
      vocabCount > 0 ? `Vocab Spotlight (${vocabCount})` : "Vocab Spotlight";

    if (!shouldShow) return;

    // Selected vocabulary terms
    dom.vocabSelectedList.innerHTML = "";
    currentTask.vocab.forEach((item, idx) => {
      const badge = document.createElement("div");
      badge.className = "vocab-badge";

      const termEl = document.createElement("span");
      termEl.className = "vocab-badge__term";
      termEl.textContent = item.term;
      badge.appendChild(termEl);

      if (item.cue) {
        const cueEl = document.createElement("span");
        cueEl.className = "vocab-badge__cue";
        cueEl.textContent = "— " + item.cue;
        badge.appendChild(cueEl);
      }

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "vocab-badge__remove";
      removeBtn.setAttribute("aria-label", `Remove ${item.term}`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => {
        currentTask.vocab.splice(idx, 1);
        persistCurrentTask();
        renderVocabSpotlight();
      });
      badge.appendChild(removeBtn);

      dom.vocabSelectedList.appendChild(badge);
    });

    // Candidate word chips from the problem
    dom.vocabCandidates.innerHTML = "";
    const candidates = Parser.extractVocabularyCandidates(parsedProblem).slice(0, 14);
    const pickedSet = new Set(currentTask.vocab.map((v) => v.term.toLowerCase()));

    candidates.forEach((word) => {
      const isPicked = pickedSet.has(word.toLowerCase());
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "vocab-candidate-btn" + (isPicked ? " is-picked" : "");
      btn.textContent = word;
      btn.addEventListener("click", () => {
        if (isPicked) {
          currentTask.vocab = currentTask.vocab.filter(
            (v) => v.term.toLowerCase() !== word.toLowerCase()
          );
        } else {
          currentTask.vocab.push({ term: word, cue: "" });
        }
        persistCurrentTask();
        renderVocabSpotlight();
      });
      dom.vocabCandidates.appendChild(btn);
    });
  }

  /* =========================================================================
     Visible Thinking Panel (Persists Across Reads 1–3)
     ========================================================================= */

  function renderThinkingPanel() {
    dom.thinkingPanel.hidden = !isThinkingOpen;
    dom.toggleThinkingBtn.setAttribute("aria-pressed", String(isThinkingOpen));

    const totalNotes =
      currentTask.thinking[1].length +
      currentTask.thinking[2].length +
      currentTask.thinking[3].length;
    dom.toggleThinkingBtn.textContent =
      totalNotes > 0 ? `Visible Thinking (${totalNotes})` : "Visible Thinking";

    dom.thinkingGroups.forEach((group) => {
      const r = Number(group.dataset.thinkingRead);
      group.classList.toggle("is-active-read", r === activePresentRead);
    });

    [1, 2, 3].forEach((r) => {
      const listEl = dom.thinkingLists[r];
      listEl.innerHTML = "";
      currentTask.thinking[r].forEach((note, idx) => {
        const li = document.createElement("li");
        li.className = "thinking-item";

        const span = document.createElement("span");
        span.textContent = note;

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "thinking-item__delete";
        delBtn.setAttribute("aria-label", "Remove note");
        delBtn.textContent = "×";
        delBtn.addEventListener("click", () => {
          currentTask.thinking[r].splice(idx, 1);
          persistCurrentTask();
          renderThinkingPanel();
        });

        li.appendChild(span);
        li.appendChild(delBtn);
        listEl.appendChild(li);
      });
    });
  }

  /* =========================================================================
     Classroom Countdown Timer (15s | 30s | 60s | 90s + Think/Partner/Share)
     ========================================================================= */

  function formatSeconds(totalSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return String(mins).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
  }

  function updateTimerUI() {
    dom.timerDisplay.textContent = formatSeconds(timerRemaining);
    const pct = timerDuration > 0 ? (timerRemaining / timerDuration) * 100 : 0;
    dom.timerProgressFill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    dom.thinkTimer.classList.toggle("is-finished", timerRemaining === 0);

    // Update activity mode visual state
    dom.thinkTimer.classList.toggle("is-mode-think", activeTimerMode === "think");
    dom.thinkTimer.classList.toggle("is-mode-partner", activeTimerMode === "partner");
    dom.thinkTimer.classList.toggle("is-mode-share", activeTimerMode === "share");

    if (activeTimerMode && TIMER_MODES[activeTimerMode]) {
      const modeInfo = TIMER_MODES[activeTimerMode];
      dom.timerLabel.hidden = true;
      dom.timerModeBadge.hidden = false;
      dom.timerModeBadge.textContent = modeInfo.badge;
      dom.timerModeBadge.className = "timer-mode-badge " + modeInfo.badgeClass;
    } else {
      dom.timerLabel.hidden = false;
      dom.timerLabel.textContent = "Timer";
      dom.timerModeBadge.hidden = true;
      dom.timerModeBadge.textContent = "";
      dom.timerModeBadge.className = "timer-mode-badge";
    }

    dom.timerModePills.forEach((btn) => {
      const isActive = btn.dataset.timerMode === activeTimerMode;
      btn.classList.toggle("is-active", isActive);
      btn.setAttribute("aria-pressed", String(isActive));
    });

    if (timerIntervalId) {
      dom.timerToggleBtn.textContent = "Pause";
    } else if (timerRemaining === 0) {
      dom.timerToggleBtn.textContent = "Restart";
    } else if (timerRemaining < timerDuration) {
      dom.timerToggleBtn.textContent = "Resume";
    } else {
      dom.timerToggleBtn.textContent = "Start";
    }

    dom.timerPresets.forEach((btn) => {
      btn.classList.toggle("is-active", Number(btn.dataset.seconds) === timerDuration);
    });
  }

  function toggleTimerMode(mode) {
    activeTimerMode = activeTimerMode === mode ? null : mode;
    updateTimerUI();
  }

  function startTimer() {
    if (timerRemaining <= 0) {
      timerRemaining = timerDuration;
    }
    if (timerIntervalId) return;

    timerIntervalId = window.setInterval(() => {
      timerRemaining = Math.max(0, timerRemaining - 1);
      updateTimerUI();
      if (timerRemaining === 0) {
        pauseTimer();
        const doneMsg =
          activeTimerMode && TIMER_MODES[activeTimerMode]
            ? TIMER_MODES[activeTimerMode].toast
            : "Timer complete!";
        showToast(doneMsg);
      }
    }, 1000);
    updateTimerUI();
  }

  function pauseTimer() {
    if (timerIntervalId) {
      window.clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
    updateTimerUI();
  }

  function resetTimer(newDuration) {
    pauseTimer();
    if (typeof newDuration === "number") {
      timerDuration = newDuration;
    }
    timerRemaining = timerDuration;
    updateTimerUI();
  }

  /* =========================================================================
     Importers & Modals
     ========================================================================= */

  function showImportProgress(pct, label) {
    dom.importProgress.hidden = false;
    dom.importProgressPct.textContent = `${Math.round(pct)}%`;
    dom.importProgressBar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    dom.importProgressLabel.textContent = label || "Processing…";
  }

  function hideImportProgress() {
    window.setTimeout(() => {
      dom.importProgress.hidden = true;
    }, 500);
  }

  function openModal(modalEl) {
    modalEl.hidden = false;
  }

  function closeModal(modalEl) {
    modalEl.hidden = true;
  }

  function openTrimModal(result) {
    pendingTrimFullText = result.text || "";
    dom.trimModalSource.textContent = result.sourceLabel ? `Source: ${result.sourceLabel}` : "";
    dom.trimSectionsList.innerHTML = "";

    const sections = Array.isArray(result.sections) ? result.sections : [];
    sections.forEach((sec, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "trim-section-btn" + (idx === 0 ? " is-selected" : "");

      const lbl = document.createElement("span");
      lbl.className = "trim-section-btn__label";
      lbl.textContent = sec.label;

      const prev = document.createElement("span");
      prev.className = "trim-section-btn__preview";
      prev.textContent = sec.text.length > 180 ? sec.text.slice(0, 180) + "…" : sec.text;

      btn.appendChild(lbl);
      btn.appendChild(prev);

      btn.addEventListener("click", () => {
        Array.from(dom.trimSectionsList.children).forEach((el) =>
          el.classList.remove("is-selected")
        );
        btn.classList.add("is-selected");
        dom.trimTextarea.value = sec.text;
      });

      dom.trimSectionsList.appendChild(btn);
    });

    dom.trimTextarea.value = sections.length > 0 ? sections[0].text : pendingTrimFullText;
    openModal(dom.trimModal);
  }

  function handleImportResult(result) {
    if (!result || result.cancelled) return;
    if (result.setupPending) {
      openModal(dom.drivePendingModal);
      return;
    }

    const extracted = (result.text || "").trim();
    if (!extracted) {
      showToast("No readable text was found in that file.");
      return;
    }

    const sections = Array.isArray(result.sections) ? result.sections : [];
    // If multi-slide or multi-paragraph, let the teacher quickly isolate the exact problem
    if (sections.length > 1) {
      openTrimModal(result);
    } else {
      setNewProblemText(extracted, { createFreshTask: true });
      showToast(`Loaded problem from ${result.sourceLabel || "file"}.`);
    }
  }

  async function runFileImport(file) {
    if (!file) return;
    try {
      const result = await Importers.extractFromLocalFile(file, showImportProgress);
      handleImportResult(result);
    } catch (err) {
      showToast(err && err.message ? err.message : "Could not read file.");
    } finally {
      hideImportProgress();
    }
  }

  /* =========================================================================
     Event Binding
     ========================================================================= */

  function bindEvents() {
    // Problem input
    dom.problemInput.addEventListener("input", () => {
      setNewProblemText(dom.problemInput.value, { createFreshTask: false });
    });

    // Clipboard screenshot paste (Ctrl+V) anywhere on the textarea or page in Prep Mode
    document.addEventListener("paste", (event) => {
      if (isPresenting) return;
      const clipboard = event.clipboardData;
      if (!clipboard || !clipboard.items) return;

      const imageItem = Array.from(clipboard.items).find((item) =>
        item.type && item.type.startsWith("image/")
      );
      if (!imageItem) return;

      const blob = imageItem.getAsFile();
      if (!blob) return;

      event.preventDefault();
      showToast("Screenshot detected — running OCR…");
      Importers.extractFromImage(blob, showImportProgress)
        .then(handleImportResult)
        .catch((err) => {
          showToast(err && err.message ? err.message : "OCR failed for pasted screenshot.");
        })
        .finally(hideImportProgress);
    });

    // Drag and drop on the Input Panel
    ["dragenter", "dragover"].forEach((evtName) => {
      dom.dropZone.addEventListener(evtName, (e) => {
        e.preventDefault();
        dom.dropZone.classList.add("is-dragover");
      });
    });

    ["dragleave", "drop"].forEach((evtName) => {
      dom.dropZone.addEventListener(evtName, (e) => {
        e.preventDefault();
        if (evtName === "dragleave" && dom.dropZone.contains(e.relatedTarget)) return;
        dom.dropZone.classList.remove("is-dragover");
      });
    });

    dom.dropZone.addEventListener("drop", (e) => {
      const files = e.dataTransfer && e.dataTransfer.files;
      if (files && files.length > 0) {
        runFileImport(files[0]);
      }
    });

    // Load Example & Clear
    dom.loadExampleBtn.addEventListener("click", () => {
      setNewProblemText(EXAMPLE_PROBLEM, { createFreshTask: true });
      showToast("Example problem loaded.");
    });

    dom.clearProblemBtn.addEventListener("click", () => {
      currentTask = createEmptyTask("");
      parsedProblem = Parser.parseProblem("");
      syncAllViews();
      dom.problemInput.focus();
    });

    // Google Drive button tooltip & click
    if (!Importers.isGoogleDriveConfigured()) {
      dom.driveImportBtn.title = "Google Drive setup pending — click for details";
    }

    dom.driveImportBtn.addEventListener("click", async () => {
      if (!Importers.isGoogleDriveConfigured()) {
        openModal(dom.drivePendingModal);
        return;
      }
      try {
        const result = await Importers.importFromGoogleDrive(showImportProgress);
        handleImportResult(result);
      } catch (err) {
        showToast(err && err.message ? err.message : "Google Drive import failed.");
      } finally {
        hideImportProgress();
      }
    });

    // Image & Local File upload buttons
    dom.imageUploadBtn.addEventListener("click", () => dom.imageFileInput.click());
    dom.imageFileInput.addEventListener("change", () => {
      const file = dom.imageFileInput.files && dom.imageFileInput.files[0];
      dom.imageFileInput.value = "";
      if (file) runFileImport(file);
    });

    dom.localFileBtn.addEventListener("click", () => dom.localFileInput.click());
    dom.localFileInput.addEventListener("change", () => {
      const file = dom.localFileInput.files && dom.localFileInput.files[0];
      dom.localFileInput.value = "";
      if (file) runFileImport(file);
    });

    // Read 1 & Read 2 mode toggles (Click Words vs Edit Text)
    [dom.r1ModeTokensBtn, dom.r1ModeTextBtn, dom.r2ModeTokensBtn, dom.r2ModeTextBtn].forEach(
      (btn) => {
        btn.addEventListener("click", () => {
          const readNum = Number(btn.dataset.read);
          const mode = btn.dataset.mode;
          if (mode === "text" && currentTask.customText[readNum] === null) {
            currentTask.customText[readNum] = Parser.renderCleanText(
              parsedProblem,
              readNum,
              currentTask.overrides[readNum]
            );
          }
          currentTask.editMode[readNum] = mode;
          renderReadCard(readNum);
          renderPrintSheet();
          persistCurrentTask();
        });
      }
    );

    // Direct inline text edits for Read 1, Read 2, Read 3
    dom.r1TextEditor.addEventListener("input", () => {
      currentTask.editMode[1] = "text";
      currentTask.customText[1] = dom.r1TextEditor.value;
      dom.r1CleanPreview.textContent = dom.r1TextEditor.value;
      dom.r1ResetBtn.hidden = false;
      persistCurrentTask();
    });

    dom.r2TextEditor.addEventListener("input", () => {
      currentTask.editMode[2] = "text";
      currentTask.customText[2] = dom.r2TextEditor.value;
      dom.r2CleanPreview.textContent = dom.r2TextEditor.value;
      dom.r2ResetBtn.hidden = false;
      renderPrintSheet();
      persistCurrentTask();
    });

    dom.r3TextEditor.addEventListener("input", () => {
      currentTask.customText[3] = dom.r3TextEditor.value;
      dom.r3ResetBtn.hidden = !hasReadCustomizations(3);
      renderPrintSheet();
      persistCurrentTask();
    });

    // Reset buttons on Read cards
    dom.r1ResetBtn.addEventListener("click", () => {
      currentTask.overrides[1] = {};
      currentTask.customText[1] = null;
      currentTask.editMode[1] = "tokens";
      renderReadCard(1);
      persistCurrentTask();
      showToast("Read 1 reset to automatic parsing.");
    });

    dom.r2ResetBtn.addEventListener("click", () => {
      currentTask.overrides[2] = {};
      currentTask.customText[2] = null;
      currentTask.editMode[2] = "tokens";
      renderReadCard(2);
      renderPrintSheet();
      persistCurrentTask();
      showToast("Read 2 reset to automatic parsing.");
    });

    dom.r3ResetBtn.addEventListener("click", () => {
      currentTask.customText[3] = null;
      renderReadCard(3);
      renderPrintSheet();
      persistCurrentTask();
      showToast("Read 3 restored to original problem.");
    });

    // Editable guiding prompts
    [
      { el: dom.r1PromptInput, num: 1 },
      { el: dom.r2PromptInput, num: 2 },
      { el: dom.r3PromptInput, num: 3 }
    ].forEach(({ el, num }) => {
      el.addEventListener("input", () => {
        currentTask.prompts[num] = el.value;
        renderPrintSheet();
        if (isPresenting && activePresentRead === num) {
          dom.presentGuidingPrompt.textContent = el.value || DEFAULT_PROMPTS[num];
        }
        persistCurrentTask();
      });
    });

    // Print hide-question toggle
    dom.printHideQuestionToggle.addEventListener("change", () => {
      currentTask.hideQuestionOnPrint = dom.printHideQuestionToggle.checked;
      renderPrintSheet();
      persistCurrentTask();
    });

    // Print & Present buttons
    dom.headerPrintBtn.addEventListener("click", triggerPrint);
    dom.prepPrintBtn.addEventListener("click", triggerPrint);
    dom.headerPresentBtn.addEventListener("click", () => enterPresentMode(1));
    dom.prepPresentBtn.addEventListener("click", () => enterPresentMode(1));

    // Present Mode controls
    dom.exitPresentBtn.addEventListener("click", exitPresentMode);

    dom.presentSteps.forEach((btn) => {
      btn.addEventListener("click", () => {
        setPresentRead(Number(btn.dataset.presentRead));
      });
    });

    dom.presentPrevBtn.addEventListener("click", () => {
      if (activePresentRead > 1) setPresentRead(activePresentRead - 1);
    });

    dom.presentNextBtn.addEventListener("click", () => {
      if (activePresentRead < 3) {
        setPresentRead(activePresentRead + 1);
      } else {
        setPresentRead(1);
      }
    });

    // Font size controls in Present Mode
    dom.fontDecBtn.addEventListener("click", () => {
      presentFontScale = Math.max(0.75, Math.round((presentFontScale - 0.1) * 10) / 10);
      renderPresentStage();
    });

    dom.fontIncBtn.addEventListener("click", () => {
      presentFontScale = Math.min(1.45, Math.round((presentFontScale + 0.1) * 10) / 10);
      renderPresentStage();
    });

    // Fullscreen toggle
    dom.fullscreenBtn.addEventListener("click", () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {
          showToast("Fullscreen is unavailable in this browser window.");
        });
      } else if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    });

    document.addEventListener("fullscreenchange", () => {
      dom.fullscreenBtn.textContent = document.fullscreenElement
        ? "Exit Fullscreen"
        : "Fullscreen";
    });

    // Vocabulary Spotlight toggle & form
    dom.toggleVocabBtn.addEventListener("click", () => {
      isVocabOpen = !isVocabOpen;
      renderVocabSpotlight();
    });

    dom.closeVocabBtn.addEventListener("click", () => {
      isVocabOpen = false;
      renderVocabSpotlight();
    });

    dom.vocabCustomForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const term = dom.vocabTermInput.value.trim();
      const cue = dom.vocabCueInput.value.trim();
      if (!term) return;
      currentTask.vocab.push({ term, cue });
      dom.vocabTermInput.value = "";
      dom.vocabCueInput.value = "";
      persistCurrentTask();
      renderVocabSpotlight();
    });

    // Visible Thinking panel toggle & forms
    dom.toggleThinkingBtn.addEventListener("click", () => {
      isThinkingOpen = !isThinkingOpen;
      renderThinkingPanel();
    });

    dom.closeThinkingBtn.addEventListener("click", () => {
      isThinkingOpen = false;
      renderThinkingPanel();
    });

    dom.thinkingForms.forEach((form) => {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const readNum = Number(form.dataset.thinkingForm);
        const input = form.querySelector("input");
        const val = input ? input.value.trim() : "";
        if (!val) return;
        currentTask.thinking[readNum].push(val);
        input.value = "";
        persistCurrentTask();
        renderThinkingPanel();
      });
    });

    // Classroom Timer presets, activity mode pills, Start/Pause/Reset
    dom.timerModePills.forEach((btn) => {
      btn.addEventListener("click", () => {
        toggleTimerMode(btn.dataset.timerMode);
      });
    });

    dom.timerPresets.forEach((btn) => {
      btn.addEventListener("click", () => {
        resetTimer(Number(btn.dataset.seconds));
      });
    });

    dom.timerToggleBtn.addEventListener("click", () => {
      if (timerIntervalId) {
        pauseTimer();
      } else {
        startTimer();
      }
    });

    dom.timerResetBtn.addEventListener("click", () => {
      resetTimer();
    });

    // Keyboard shortcuts in Present Mode (ArrowLeft / ArrowRight / Escape)
    document.addEventListener("keydown", (e) => {
      if (!isPresenting) return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || e.target.isContentEditable) {
        return;
      }

      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (activePresentRead < 3) setPresentRead(activePresentRead + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (activePresentRead > 1) setPresentRead(activePresentRead - 1);
      } else if (e.key === "Escape" && !document.fullscreenElement) {
        e.preventDefault();
        exitPresentMode();
      }
    });

    // Modal close buttons & backdrop clicks
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-close-modal");
        const el = document.getElementById(id);
        if (el) closeModal(el);
      });
    });

    [dom.drivePendingModal, dom.trimModal].forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) closeModal(backdrop);
      });
    });

    // Trim modal actions
    dom.trimUseAllBtn.addEventListener("click", () => {
      dom.trimTextarea.value = pendingTrimFullText;
    });

    dom.trimApplyBtn.addEventListener("click", () => {
      const selectedText = dom.trimTextarea.value.trim();
      closeModal(dom.trimModal);
      if (selectedText) {
        setNewProblemText(selectedText, { createFreshTask: true });
        showToast("Selected problem loaded.");
      }
    });
  }

  /* =========================================================================
     Initialization
     ========================================================================= */

  function init() {
    loadStorage();
    parsedProblem = Parser.parseProblem(currentTask.rawText);
    bindEvents();
    syncAllViews();
    updateTimerUI();
  }

  init();
})();
