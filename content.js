(function () {
  if (window.__chatOutlineLoaded) {
    return;
  }
  window.__chatOutlineLoaded = true;

  var ROOT_ID = "chat-outline-root";
  var TARGET_ATTR = "data-chat-outline-id";
  var HIGHLIGHT_CLASS = "chat-outline-highlight";
  var currentUrl = location.href;
  var state = {
    items: [],
    filter: "",
    isOpen: true,
    activeId: ""
  };
  var refs = {};
  var refreshTimer = null;
  var urlCheckTimer = null;
  var signature = "";
  var nodeSeq = 0;

  var SITE_CONFIGS = {
    chatgpt: {
      hostnames: ["chat.openai.com", "chatgpt.com"],
      selectors: [
        '[data-message-author-role="user"]',
        'article[data-testid^="conversation-turn-"] [data-message-author-role="user"]',
        'main article'
      ],
      isLikelyQuestionNode: function (node) {
        return hasText(node) && node.getAttribute("data-message-author-role") === "user";
      }
    },
    gemini: {
      hostnames: ["gemini.google.com"],
      selectors: [
        "user-query",
        '[data-test-id="user-query"]',
        '[class*="query-text"]',
        '[class*="user-query"]'
      ],
      isLikelyQuestionNode: function (node) {
        return hasText(node);
      }
    },
    claude: {
      hostnames: ["claude.ai"],
      selectors: [
        '[data-testid="user-message"]',
        '[data-testid*="user"]',
        '[class*="userMessage"]',
        '[class*="font-user-message"]'
      ],
      isLikelyQuestionNode: function (node) {
        return hasText(node);
      }
    }
  };

  function init() {
    ensureUi();
    refresh();
    observeDom();
    monitorUrlChanges();
  }

  function ensureUi() {
    if (document.getElementById(ROOT_ID)) {
      return;
    }

    var root = document.createElement("div");
    root.id = ROOT_ID;

    var toggle = document.createElement("button");
    toggle.className = "chat-outline-toggle chat-outline-hidden";
    toggle.type = "button";
    toggle.title = "打开问题目录";
    toggle.textContent = "问";
    toggle.addEventListener("click", function () {
      state.isOpen = true;
      render();
    });

    var panel = document.createElement("aside");
    panel.className = "chat-outline-panel";

    var header = document.createElement("div");
    header.className = "chat-outline-header";

    var titleRow = document.createElement("div");
    titleRow.className = "chat-outline-title-row";

    var titleWrap = document.createElement("div");
    var title = document.createElement("h2");
    title.className = "chat-outline-title";
    title.textContent = "问题目录";
    var subtitle = document.createElement("div");
    subtitle.className = "chat-outline-subtitle";
    subtitle.textContent = "正在扫描当前会话";
    titleWrap.appendChild(title);
    titleWrap.appendChild(subtitle);

    var actions = document.createElement("div");
    actions.className = "chat-outline-actions";

    var refreshBtn = document.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.className = "chat-outline-icon-btn";
    refreshBtn.title = "刷新";
    refreshBtn.textContent = "↻";
    refreshBtn.addEventListener("click", function () {
      refresh();
    });

    var collapseBtn = document.createElement("button");
    collapseBtn.type = "button";
    collapseBtn.className = "chat-outline-icon-btn";
    collapseBtn.title = "收起";
    collapseBtn.textContent = "—";
    collapseBtn.addEventListener("click", function () {
      state.isOpen = false;
      render();
    });

    actions.appendChild(refreshBtn);
    actions.appendChild(collapseBtn);
    titleRow.appendChild(titleWrap);
    titleRow.appendChild(actions);

    var search = document.createElement("input");
    search.className = "chat-outline-search";
    search.type = "search";
    search.placeholder = "筛选你问过的问题";
    search.addEventListener("input", function (event) {
      state.filter = event.target.value.trim().toLowerCase();
      renderList();
    });

    header.appendChild(titleRow);
    header.appendChild(search);

    var list = document.createElement("div");
    list.className = "chat-outline-list";
    list.addEventListener("click", handleListClick);

    panel.appendChild(header);
    panel.appendChild(list);
    root.appendChild(toggle);
    root.appendChild(panel);
    document.documentElement.appendChild(root);

    refs.root = root;
    refs.toggle = toggle;
    refs.panel = panel;
    refs.search = search;
    refs.subtitle = subtitle;
    refs.list = list;
  }

  function render() {
    refs.panel.classList.toggle("chat-outline-hidden", !state.isOpen);
    refs.toggle.classList.toggle("chat-outline-hidden", state.isOpen);
    renderList();
  }

  function renderList() {
    if (!refs.list) {
      return;
    }

    refs.subtitle.textContent = "共 " + state.items.length + " 条提问";
    refs.list.textContent = "";

    var filtered = state.items.filter(function (item) {
      if (!state.filter) {
        return true;
      }
      return item.text.toLowerCase().indexOf(state.filter) !== -1;
    });

    if (!filtered.length) {
      var empty = document.createElement("div");
      empty.className = "chat-outline-empty";
      empty.textContent = state.items.length
        ? "没有匹配到问题，换个关键词试试。"
        : "当前还没识别到你的提问。你可以先滚动页面，或点右上角刷新再试一次。";
      refs.list.appendChild(empty);
      return;
    }

    var fragment = document.createDocumentFragment();

    filtered.forEach(function (item, index) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "chat-outline-item" + (state.activeId === item.id ? " is-active" : "");
      button.setAttribute("data-outline-item-id", item.id);

      var badge = document.createElement("span");
      badge.className = "chat-outline-index";
      badge.textContent = String(index + 1);

      var text = document.createElement("span");
      text.className = "chat-outline-text";
      text.textContent = item.text;

      button.appendChild(badge);
      button.appendChild(text);
      fragment.appendChild(button);
    });

    refs.list.appendChild(fragment);
  }

  function handleListClick(event) {
    var button = event.target.closest("[data-outline-item-id]");
    if (!button) {
      return;
    }
    focusItem(button.getAttribute("data-outline-item-id"));
  }

  function focusItem(id) {
    var item = findItemById(id);
    var target = item && item.node && item.node.isConnected
      ? item.node
      : document.querySelector("[" + TARGET_ATTR + '="' + cssEscape(id) + '"]');
    if (!target) {
      refresh();
      item = findItemById(id);
      target = item && item.node && item.node.isConnected ? item.node : null;
    }
    if (!target) {
      return;
    }

    state.activeId = id;
    updateActiveStyles();
    scrollToTarget(target);
  }

  function scrollToTarget(target) {
    target.scrollIntoView({
      behavior: "smooth",
      block: "center",
      inline: "nearest"
    });

    window.requestAnimationFrame(function () {
      flashTarget(target);
    });
  }

  function flashTarget(node) {
    node.classList.remove(HIGHLIGHT_CLASS);
    window.requestAnimationFrame(function () {
      node.classList.add(HIGHLIGHT_CLASS);
      window.setTimeout(function () {
        node.classList.remove(HIGHLIGHT_CLASS);
      }, 1800);
    });
  }

  function refresh() {
    ensureUi();
    var items = collectQuestions();
    var nextSignature = buildSignature(items);

    state.items = items;
    if (!items.some(function (item) { return item.id === state.activeId; })) {
      state.activeId = "";
    }

    if (signature !== nextSignature) {
      signature = nextSignature;
      render();
      return;
    }

    updateActiveStyles();
    refs.subtitle.textContent = "共 " + state.items.length + " 条提问";
  }

  function collectQuestions() {
    var config = getActiveSiteConfig();
    if (!config) {
      return [];
    }

    var candidates = [];
    config.selectors.forEach(function (selector) {
      document.querySelectorAll(selector).forEach(function (node) {
        if (candidates.indexOf(node) === -1 && config.isLikelyQuestionNode(node)) {
          candidates.push(node);
        }
      });
    });

    if (!candidates.length) {
      candidates = fallbackQuestionNodes();
    }

    candidates = dedupeCandidateNodes(candidates);

    var seen = new Set();
    var result = [];
    candidates.forEach(function (node, index) {
      var text = normalizeText(node.innerText || node.textContent || "");
      if (!text || text.length < 2) {
        return;
      }
      var key = canonicalizeQuestionText(text).slice(0, 160);
      if (seen.has(key)) {
        return;
      }
      seen.add(key);

      var id = getNodeId(node, index);
      node.setAttribute(TARGET_ATTR, id);
      node.classList.add("chat-outline-target");

      result.push({
        id: id,
        node: node,
        text: shorten(text, 88)
      });
    });

    return result;
  }

  function getActiveSiteConfig() {
    var host = location.hostname;
    return Object.keys(SITE_CONFIGS)
      .map(function (key) { return SITE_CONFIGS[key]; })
      .find(function (config) { return config.hostnames.indexOf(host) !== -1; }) || null;
  }

  function fallbackQuestionNodes() {
    var selectors = [
      "main [data-message-author-role]",
      "main article",
      "main section",
      "main div"
    ];
    var nodes = [];
    selectors.forEach(function (selector) {
      document.querySelectorAll(selector).forEach(function (node) {
        if (nodes.length > 120) {
          return;
        }
        var text = normalizeText(node.innerText || "");
        if (text && text.length > 6 && text.length < 600 && looksLikeUserPrompt(node, text)) {
          nodes.push(node);
        }
      });
    });
    return nodes;
  }

  function looksLikeUserPrompt(node, text) {
    var className = typeof node.className === "string" ? node.className.toLowerCase() : "";
    var testId = (node.getAttribute("data-testid") || "").toLowerCase();
    var authorRole = (node.getAttribute("data-message-author-role") || "").toLowerCase();
    return (
      authorRole === "user" ||
      className.indexOf("user") !== -1 ||
      className.indexOf("query") !== -1 ||
      testId.indexOf("user") !== -1 ||
      testId.indexOf("query") !== -1 ||
      /^[\u4e00-\u9fa5a-zA-Z0-9][\s\S]{5,}$/.test(text)
    );
  }

  function dedupeCandidateNodes(nodes) {
    return nodes.filter(function (node, index) {
      var text = normalizeText(node.innerText || node.textContent || "");
      var normalized = canonicalizeQuestionText(text);

      return !nodes.some(function (other, otherIndex) {
        if (otherIndex === index) {
          return false;
        }

        var otherText = normalizeText(other.innerText || other.textContent || "");
        var otherNormalized = canonicalizeQuestionText(otherText);
        var sameText = normalized && otherNormalized && normalized === otherNormalized;
        var nestedDuplicate =
          sameText &&
          other !== node &&
          (other.contains(node) || node.contains(other));

        var nearDuplicate =
          normalized &&
          otherNormalized &&
          normalized.length > 12 &&
          otherNormalized.length > 12 &&
          (normalized.indexOf(otherNormalized) !== -1 || otherNormalized.indexOf(normalized) !== -1) &&
          (other.contains(node) || node.contains(other));

        if (!(nestedDuplicate || nearDuplicate)) {
          return false;
        }

        if (node.contains(other)) {
          return true;
        }

        if (other.contains(node)) {
          return false;
        }

        return otherText.length >= text.length && otherIndex < index;
      });
    });
  }

  function observeDom() {
    var observer = new MutationObserver(function () {
      scheduleRefresh();
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  function scheduleRefresh() {
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(function () {
      refresh();
    }, 500);
  }

  function monitorUrlChanges() {
    if (urlCheckTimer) {
      window.clearInterval(urlCheckTimer);
    }
    urlCheckTimer = window.setInterval(function () {
      if (location.href !== currentUrl) {
        currentUrl = location.href;
        state.filter = "";
        state.activeId = "";
        if (refs.search) {
          refs.search.value = "";
        }
        refresh();
      }
    }, 900);
  }

  function normalizeText(text) {
    return text.replace(/\s+/g, " ").replace(/\u200b/g, "").trim();
  }

  function canonicalizeQuestionText(text) {
    return normalizeText(text)
      .replace(/^(你说|你问|你提到|你刚刚说)[:：\s]*/i, "")
      .replace(/^[Qq][:：\s]*/, "")
      .replace(/[“”"']/g, "")
      .trim()
      .toLowerCase();
  }

  function shorten(text, maxLength) {
    if (text.length <= maxLength) {
      return text;
    }
    return text.slice(0, maxLength - 1) + "…";
  }

  function hasText(node) {
    return normalizeText(node.innerText || node.textContent || "").length > 0;
  }

  function findItemById(id) {
    return state.items.find(function (item) {
      return item.id === id;
    }) || null;
  }

  function getNodeId(node, fallbackIndex) {
    var existing = node.getAttribute(TARGET_ATTR) || node.getAttribute("data-chat-outline-key");
    if (existing) {
      return existing;
    }

    nodeSeq += 1;
    var id = "q-" + nodeSeq + "-" + fallbackIndex;
    node.setAttribute("data-chat-outline-key", id);
    return id;
  }

  function buildSignature(items) {
    return items.map(function (item) {
      return item.id + ":" + item.text;
    }).join("|");
  }

  function updateActiveStyles() {
    if (!refs.list) {
      return;
    }

    refs.list.querySelectorAll(".chat-outline-item").forEach(function (button) {
      var isActive = button.getAttribute("data-outline-item-id") === state.activeId;
      button.classList.toggle("is-active", isActive);
    });
  }

  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === "function") {
      return window.CSS.escape(value);
    }
    return value.replace(/"/g, '\\"');
  }

  init();
})();
