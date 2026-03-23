const markdownInput = document.querySelector("#markdownInput");
const preview = document.querySelector("#preview");
const toc = document.querySelector("#toc");
const docMeta = document.querySelector("#docMeta");
const fileInput = document.querySelector("#fileInput");
const appShell = document.querySelector(".app-shell");
const sampleButton = document.querySelector("#sampleButton");
const clearButton = document.querySelector("#clearButton");
const dropzone = document.querySelector("#dropzone");
const toggleSourceButtons = document.querySelectorAll("#toggleSourceButton, [data-role='toggle-source']");
const toggleTocButtons = document.querySelectorAll("#toggleTocButton, [data-role='toggle-toc'], #tocFoldButton, #tocFoldButtonTop");
const tocExpandButton = document.querySelector("#tocExpandButton");
const tocJumpSelect = document.querySelector("#tocJumpSelect");

const sampleMarkdown = `# MarkMark

一个轻量的 Markdown 在线阅读界面，适合快速查看说明文档、笔记和技术文章。

## 为什么它足够轻

- 纯 \`HTML + CSS + JavaScript\`
- 无第三方依赖，直接打开即可用
- 输入后即时渲染，目录自动生成

## 功能预览

### 代码块

\`\`\`js
function greet(name) {
  return \`Hello, \${name}! 欢迎来到 MarkMark。\`;
}

console.log(greet("Markdown"));
\`\`\`

### 引用

> 阅读体验应该专注、清爽，而且不需要笨重的构建流程。

### 表格

| 功能 | 支持情况 |
| --- | --- |
| 标题 | 支持 |
| 列表 | 支持 |
| 表格 | 支持 |
| 本地导入 | 支持 |

### 链接

访问 [OpenAI](https://openai.com/)。
`;

let renderToken = 0;
let isSourceCollapsed = false;
let isTocCollapsed = false;
let activeHeadingId = "";
let scrollSyncFrame = 0;
let mermaidLoader = null;
let mermaidInitialized = false;
let tocScrollFrame = 0;

function isHeadingElement(node) {
  return node?.nodeType === Node.ELEMENT_NODE && /^H[1-6]$/.test(node.tagName);
}

function isPreviewScrollable() {
  return preview.scrollHeight > preview.clientHeight + 4;
}

function getReadingScrollContainer() {
  if (isPreviewScrollable()) {
    return preview;
  }

  return document.scrollingElement || document.documentElement;
}

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isDiagramBlock(codeLang, code) {
  const lang = (codeLang || "").trim().toLowerCase();
  const firstLine = code.trim().split("\n")[0]?.trim().toLowerCase() || "";

  return (
    lang === "mermaid" ||
    lang === "flowchart" ||
    firstLine.startsWith("flowchart ") ||
    firstLine.startsWith("graph ") ||
    firstLine.startsWith("sequencediagram") ||
    firstLine.startsWith("classdiagram") ||
    firstLine.startsWith("erdiagram") ||
    firstLine.startsWith("journey") ||
    firstLine.startsWith("gantt") ||
    firstLine.startsWith("statediagram")
  );
}

function renderCodeBlock(codeLang, code) {
  if (isDiagramBlock(codeLang, code)) {
    return `<div class="mermaid-wrapper"><div class="mermaid">${escapeHtml(code)}</div></div>`;
  }

  return `<pre><code class="language-${escapeHtml(codeLang)}">${escapeHtml(code)}</code></pre>`;
}

function slugify(text, index) {
  const base = text
    .toLowerCase()
    .trim()
    .replace(/[^\w\u4e00-\u9fa5\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");

  return `${base || "section"}-${index}`;
}

function parseInline(text) {
  let html = escapeHtml(text);

  html = html.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]+)")?\)/g, (_, alt, src, title) => {
    const safeAlt = escapeHtml(alt);
    const safeSrc = escapeHtml(src);
    const safeTitle = title ? ` title="${escapeHtml(title)}"` : "";
    return `<img src="${safeSrc}" alt="${safeAlt}" loading="lazy"${safeTitle}>`;
  });

  html = html.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]+)")?\)/g, (_, label, href, title) => {
    const safeLabel = label;
    const safeHref = escapeHtml(href);
    const safeTitle = title ? ` title="${escapeHtml(title)}"` : "";
    return `<a href="${safeHref}" target="_blank" rel="noreferrer"${safeTitle}>${safeLabel}</a>`;
  });

  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  html = html.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "<em>$1</em>");
  html = html.replace(/(?<!_)_([^_]+)_(?!_)/g, "<em>$1</em>");
  html = html.replace(/~~([^~]+)~~/g, "<del>$1</del>");

  return html;
}

function buildTable(lines) {
  if (lines.length < 2) {
    return `<p>${parseInline(lines.join(" "))}</p>`;
  }

  const normalize = (line) =>
    line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());

  const headers = normalize(lines[0]);
  const aligns = normalize(lines[1]).map((cell) => {
    if (/^:-+:$/.test(cell)) return "center";
    if (/^-+:$/.test(cell)) return "right";
    if (/^:-+$/.test(cell)) return "left";
    return "left";
  });

  const rows = lines.slice(2).map(normalize);

  const thead = `<thead><tr>${headers
    .map((cell, index) => `<th style="text-align:${aligns[index] || "left"}">${parseInline(cell)}</th>`)
    .join("")}</tr></thead>`;

  const tbody = `<tbody>${rows
    .map(
      (cells) =>
        `<tr>${cells
          .map((cell, index) => `<td style="text-align:${aligns[index] || "left"}">${parseInline(cell)}</td>`)
          .join("")}</tr>`
    )
    .join("")}</tbody>`;

  return `<table>${thead}${tbody}</table>`;
}

function parseMarkdown(markdown) {
  const normalized = markdown.replace(/\r\n/g, "\n").trim();

  if (!normalized) {
    return {
      html: `
        <div class="empty-state">
          <h3>准备就绪</h3>
          <p>输入 Markdown 后，这里会即时渲染成易读的文章视图。</p>
        </div>
      `,
      headings: [],
    };
  }

  const lines = normalized.split("\n");
  const htmlParts = [];
  const headings = [];
  let paragraphBuffer = [];
  let listBuffer = [];
  let blockquoteBuffer = [];
  let tableBuffer = [];
  let codeBuffer = [];
  let codeLang = "";
  let inCodeBlock = false;
  let orderedList = false;

  const flushParagraph = () => {
    if (!paragraphBuffer.length) return;
    htmlParts.push(`<p>${parseInline(paragraphBuffer.join(" "))}</p>`);
    paragraphBuffer = [];
  };

  const flushList = () => {
    if (!listBuffer.length) return;
    const tag = orderedList ? "ol" : "ul";
    htmlParts.push(`<${tag}>${listBuffer.map((item) => `<li>${parseInline(item)}</li>`).join("")}</${tag}>`);
    listBuffer = [];
  };

  const flushBlockquote = () => {
    if (!blockquoteBuffer.length) return;
    htmlParts.push(`<blockquote>${blockquoteBuffer.map((line) => `<p>${parseInline(line)}</p>`).join("")}</blockquote>`);
    blockquoteBuffer = [];
  };

  const flushTable = () => {
    if (!tableBuffer.length) return;
    htmlParts.push(buildTable(tableBuffer));
    tableBuffer = [];
  };

  const flushAll = () => {
    flushParagraph();
    flushList();
    flushBlockquote();
    flushTable();
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (trimmed.startsWith("```")) {
      flushAll();
      if (inCodeBlock) {
        htmlParts.push(renderCodeBlock(codeLang, codeBuffer.join("\n")));
        codeBuffer = [];
        codeLang = "";
        inCodeBlock = false;
      } else {
        codeLang = trimmed.slice(3).trim();
        inCodeBlock = true;
      }
      return;
    }

    if (inCodeBlock) {
      codeBuffer.push(rawLine);
      return;
    }

    if (!trimmed) {
      flushAll();
      return;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      flushAll();
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      const id = slugify(text, headings.length + 1);
      headings.push({ level, text, id });
      htmlParts.push(`<h${level} id="${id}">${parseInline(text)}</h${level}>`);
      return;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushAll();
      htmlParts.push("<hr>");
      return;
    }

    if (trimmed.startsWith(">")) {
      flushParagraph();
      flushList();
      flushTable();
      blockquoteBuffer.push(trimmed.replace(/^>\s?/, ""));
      return;
    }

    const listMatch = trimmed.match(/^([-*]|\d+\.)\s+(.*)$/);
    if (listMatch) {
      flushParagraph();
      flushBlockquote();
      flushTable();
      const isOrdered = /\d+\./.test(listMatch[1]);
      if (listBuffer.length && orderedList !== isOrdered) {
        flushList();
      }
      orderedList = isOrdered;
      listBuffer.push(listMatch[2]);
      return;
    }

    if (trimmed.includes("|") && index + 1 < lines.length && /^\s*\|?[:\- ]+\|[:\-| ]+\s*$/.test(lines[index + 1])) {
      flushParagraph();
      flushList();
      flushBlockquote();
      tableBuffer.push(trimmed);
      return;
    }

    if (tableBuffer.length && trimmed.includes("|")) {
      tableBuffer.push(trimmed);
      return;
    }

    paragraphBuffer.push(trimmed);
  });

  flushAll();

  if (inCodeBlock) {
    htmlParts.push(renderCodeBlock(codeLang, codeBuffer.join("\n")));
  }

  return {
    html: htmlParts.join("\n"),
    headings,
  };
}

function updateMeta(markdown, headings) {
  const text = markdown.trim();
  if (!text) {
    docMeta.textContent = "等待内容加载";
    return;
  }

  const words = text
    .replace(/```[\s\S]*?```/g, "")
    .split(/\s+/)
    .filter(Boolean).length;

  docMeta.textContent = `${headings.length} 个标题 · ${words} 个词/片段`;
}

function buildTocTree(headings) {
  const roots = [];
  const stack = [];

  headings.forEach((heading) => {
    const node = {
      ...heading,
      children: [],
    };

    while (stack.length && stack[stack.length - 1].level >= node.level) {
      stack.pop();
    }

    if (stack.length) {
      stack[stack.length - 1].children.push(node);
    } else {
      roots.push(node);
    }

    stack.push(node);
  });

  return roots;
}

function renderTocTree(nodes) {
  if (!nodes.length) {
    return "";
  }

  return `<ul class="toc-tree">${nodes
    .map((node) => {
      const hasChildren = node.children.length > 0;
      const toggle = hasChildren
        ? `<button type="button" class="toc-toggle" data-toc-toggle="true" aria-expanded="true" aria-label="折叠 ${escapeHtml(
            node.text
          )} 子目录"><span class="toc-toggle-glyph">▾</span></button>`
        : `<span class="toc-toggle-placeholder" aria-hidden="true"></span>`;

      return `
        <li class="toc-item level-${node.level}" data-level="${node.level}" data-toc-item="${node.id}">
          <div class="toc-row">
            ${toggle}
            <a href="#${node.id}" data-target="${node.id}" class="toc-link">${escapeHtml(node.text)}</a>
          </div>
          ${hasChildren ? `<div class="toc-children">${renderTocTree(node.children)}</div>` : ""}
        </li>
      `;
    })
    .join("")}</ul>`;
}

function updateToc(headings) {
  if (!headings.length) {
    toc.innerHTML = '<p class="toc-empty">文档暂无可导航的标题</p>';
    activeHeadingId = "";
    updateTocJumpSelect([]);
    return;
  }

  toc.innerHTML = renderTocTree(buildTocTree(headings));
  updateTocJumpSelect(headings);

  syncActiveHeading();
}

function updateTocJumpSelect(headings) {
  if (!tocJumpSelect) return;
  
  const currentValue = tocJumpSelect.value;
  tocJumpSelect.innerHTML = '<option value="">快速跳转...</option>';
  
  headings.forEach((heading) => {
    const option = document.createElement("option");
    option.value = heading.id;
    option.textContent = "  ".repeat(heading.level - 1) + heading.text;
    tocJumpSelect.appendChild(option);
  });
  
  if (currentValue && document.getElementById(currentValue)) {
    tocJumpSelect.value = currentValue;
  }
}

function syncToggleButtons() {
  toggleSourceButtons.forEach((button) => {
    button.textContent = isSourceCollapsed ? "展开源码" : "折叠源码";
    button.classList.toggle("is-active", isSourceCollapsed);
    button.setAttribute("aria-pressed", String(isSourceCollapsed));
  });
  toggleTocButtons.forEach((button) => {
    // 图标按钮显示 «/»，文字按钮显示"折叠目录"/"展开目录"
    if (button.id === "tocFoldButton") {
      button.textContent = isTocCollapsed ? "展开目录" : "折叠目录";
    } else {
      button.textContent = isTocCollapsed ? "»" : "«";
    }
    button.classList.toggle("is-active", isTocCollapsed);
    button.setAttribute("aria-pressed", String(isTocCollapsed));
  });
}

function persistSourceState() {
  try {
    window.localStorage.setItem("markmark-source-collapsed", String(isSourceCollapsed));
    window.localStorage.setItem("markmark-toc-collapsed", String(isTocCollapsed));
  } catch (error) {
    console.warn("无法保存折叠状态", error);
  }
}

function setSourceCollapsed(collapsed) {
  isSourceCollapsed = collapsed;
  appShell.classList.toggle("source-collapsed", isSourceCollapsed);
  syncToggleButtons();
  persistSourceState();
  syncActiveHeading();
}

function setTocCollapsedState(collapsed) {
  isTocCollapsed = collapsed;
  appShell.classList.toggle("toc-collapsed", isTocCollapsed);
  syncToggleButtons();
  persistSourceState();
}

function restoreSourceState() {
  try {
    isSourceCollapsed = window.localStorage.getItem("markmark-source-collapsed") === "true";
  } catch (error) {
    isSourceCollapsed = false;
  }
}

function restoreTocState() {
  try {
    isTocCollapsed = window.localStorage.getItem("markmark-toc-collapsed") === "true";
  } catch (error) {
    isTocCollapsed = false;
  }
}

function render(markdown) {
  renderToken += 1;
  const token = renderToken;

  window.requestAnimationFrame(() => {
    if (token !== renderToken) return;
    const { html, headings } = parseMarkdown(markdown);
    preview.innerHTML = html;
    enhanceCollapsibleSections();
    updateToc(headings);
    updateMeta(markdown, headings);
    syncActiveHeading();
    renderDiagrams();
  });
}

function getVisibleHeadings() {
  return Array.from(preview.querySelectorAll("h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]")).filter(
    (heading) => heading.offsetParent !== null
  );
}

function createSectionToggle(level) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "section-toggle";
  button.dataset.sectionToggle = "true";
  button.setAttribute("aria-expanded", "true");
  button.setAttribute("aria-label", `折叠 H${level} 章节`);
  button.innerHTML = '<span class="section-toggle-glyph">▾</span>';
  return button;
}

function enhanceCollapsibleSections() {
  const nodes = Array.from(preview.childNodes);
  if (!nodes.some(isHeadingElement)) {
    return;
  }

  const fragment = document.createDocumentFragment();
  const stack = [{ level: 0, container: fragment }];

  nodes.forEach((node) => {
    if (isHeadingElement(node)) {
      const level = Number(node.tagName.slice(1));

      while (stack.length > 1 && stack[stack.length - 1].level >= level) {
        stack.pop();
      }

      const section = document.createElement("section");
      section.className = `doc-section level-${level}`;
      section.dataset.level = String(level);

      const header = document.createElement("div");
      header.className = "section-header";

      const toggle = createSectionToggle(level);
      const heading = node;
      heading.classList.add("section-title");

      header.append(toggle, heading);

      const body = document.createElement("div");
      body.className = "section-body";

      section.append(header, body);
      stack[stack.length - 1].container.append(section);
      stack.push({ level, container: body });
      return;
    }

    stack[stack.length - 1].container.append(node);
  });

  preview.replaceChildren(fragment);
}

function setSectionCollapsed(section, collapsed) {
  if (!section) return;

  const body = section.querySelector(":scope > .section-body");
  const button = section.querySelector(":scope > .section-header .section-toggle");
  if (!body || !button) return;

  section.classList.toggle("is-collapsed", collapsed);
  body.hidden = collapsed;
  button.setAttribute("aria-expanded", String(!collapsed));
  button.setAttribute("aria-label", `${collapsed ? "展开" : "折叠"} H${section.dataset.level || ""} 章节`);
}

function expandAncestorSections(element) {
  let section = element.closest(".section-body")?.closest(".doc-section");

  while (section) {
    setSectionCollapsed(section, false);
    section = section.parentElement?.closest(".section-body")?.closest(".doc-section") || null;
  }
}

function getTocScrollContainer() {
  const container = document.querySelector("#tocScroll");
  if (!container) return null;
  return container;
}

function setTocCollapsed(item, collapsed) {
  if (!item) return;

  const children = item.querySelector(":scope > .toc-children");
  const toggle = item.querySelector(":scope > .toc-row .toc-toggle");
  if (!children || !toggle) return;

  item.classList.toggle("is-collapsed", collapsed);
  children.hidden = collapsed;
  toggle.setAttribute("aria-expanded", String(!collapsed));
}

function expandTocAncestors(id) {
  let item = toc.querySelector(`[data-toc-item="${id}"]`);
  if (!item) return;

  while (item) {
    setTocCollapsed(item, false);
    item = item.parentElement?.closest(".toc-item") || null;
  }
}

function keepActiveTocItemVisible() {
  const container = getTocScrollContainer();
  const activeLink = toc.querySelector(".toc-link.is-active");
  if (!container || !activeLink) return;

  const containerRect = container.getBoundingClientRect();
  const linkRect = activeLink.getBoundingClientRect();
  const margin = 18;
  let nextTop = container.scrollTop;

  if (linkRect.top < containerRect.top + margin) {
    nextTop -= containerRect.top + margin - linkRect.top;
  } else if (linkRect.bottom > containerRect.bottom - margin) {
    nextTop += linkRect.bottom - (containerRect.bottom - margin);
  } else {
    return;
  }

  container.scrollTop = Math.max(nextTop, 0);
}

function scheduleKeepActiveTocItemVisible() {
  if (tocScrollFrame) return;
  tocScrollFrame = window.requestAnimationFrame(() => {
    tocScrollFrame = 0;
    keepActiveTocItemVisible();
  });
}


function ensureMermaidLoaded() {
  if (window.mermaid) {
    return Promise.resolve(window.mermaid);
  }

  if (mermaidLoader) {
    return mermaidLoader;
  }

  mermaidLoader = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js";
    script.async = true;
    script.onload = () => resolve(window.mermaid);
    script.onerror = () => reject(new Error("Mermaid 加载失败"));
    document.head.appendChild(script);
  });

  return mermaidLoader;
}

async function renderDiagrams() {
  const nodes = Array.from(preview.querySelectorAll(".mermaid"));
  if (!nodes.length) return;

  try {
    const mermaid = await ensureMermaidLoaded();
    if (!mermaid) return;

    if (!mermaidInitialized) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "neutral",
      });
      mermaidInitialized = true;
    }

    if (typeof mermaid.run === "function") {
      await mermaid.run({ nodes });
      return;
    }

    if (typeof mermaid.init === "function") {
      mermaid.init(undefined, nodes);
    }
  } catch (error) {
    nodes.forEach((node) => {
      node.classList.add("mermaid-error");
      node.textContent = `图表渲染失败：${error.message}`;
    });
  }
}

function setActiveHeading(id) {
  if (activeHeadingId === id) {
    scheduleKeepActiveTocItemVisible();
    return;
  }

  activeHeadingId = id;
  expandTocAncestors(id);

  const links = toc.querySelectorAll(".toc-link");
  links.forEach((link) => {
    const isActive = link.dataset.target === id;
    link.classList.toggle("is-active", isActive);
    if (isActive) {
      link.setAttribute("aria-current", "true");
    } else {
      link.removeAttribute("aria-current");
    }
  });

  scheduleKeepActiveTocItemVisible();
}

function syncActiveHeading() {
  const headings = getVisibleHeadings();
  if (!headings.length) {
    setActiveHeading("");
    return;
  }

  const scrollContainer = getReadingScrollContainer();
  let current = headings[0];

  if (scrollContainer === preview) {
    const threshold = preview.scrollTop + 80;
    headings.forEach((heading) => {
      if (heading.offsetTop <= threshold) {
        current = heading;
      }
    });

    if (preview.scrollTop + preview.clientHeight >= preview.scrollHeight - 8) {
      current = headings[headings.length - 1];
    }
  } else {
    const viewportThreshold = 120;
    headings.forEach((heading) => {
      if (heading.getBoundingClientRect().top <= viewportThreshold) {
        current = heading;
      }
    });

    const scroller = document.scrollingElement || document.documentElement;
    if (scroller.scrollTop + window.innerHeight >= scroller.scrollHeight - 8) {
      current = headings[headings.length - 1];
    }
  }

  setActiveHeading(current.id);
}

function scheduleSyncActiveHeading() {
  if (scrollSyncFrame) return;
  scrollSyncFrame = window.requestAnimationFrame(() => {
    scrollSyncFrame = 0;
    syncActiveHeading();
  });
}

function setMarkdown(content) {
  markdownInput.value = content;
  render(content);
}

function readFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => setMarkdown(String(reader.result || ""));
  reader.readAsText(file, "utf-8");
}

async function loadFromQuery() {
  const params = new URLSearchParams(window.location.search);
  const src = params.get("src");
  if (!src) return;

  try {
    const response = await fetch(src);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const content = await response.text();
    setMarkdown(content);
  } catch (error) {
    docMeta.textContent = `远程加载失败：${error.message}`;
  }
}

markdownInput.addEventListener("input", (event) => {
  render(event.target.value);
});

fileInput.addEventListener("change", (event) => {
  readFile(event.target.files?.[0]);
});

sampleButton.addEventListener("click", () => {
  setMarkdown(sampleMarkdown);
});

clearButton.addEventListener("click", () => {
  setMarkdown("");
  markdownInput.focus();
});

toc.addEventListener("click", (event) => {
  const toggle = event.target.closest("[data-toc-toggle='true']");
  if (toggle) {
    const item = toggle.closest(".toc-item");
    if (!item) return;

    const shouldCollapse = !item.classList.contains("is-collapsed");
    setTocCollapsed(item, shouldCollapse);
    return;
  }

  const link = event.target.closest(".toc-link");
  if (!link) return;

  const targetId = link.dataset.target || link.getAttribute("href")?.slice(1);
  if (!targetId) return;

  const target = document.getElementById(targetId);
  if (!target || !preview.contains(target)) return;

  event.preventDefault();
  expandTocAncestors(targetId);
  expandAncestorSections(target);
  const scrollContainer = getReadingScrollContainer();

  if (scrollContainer === preview) {
    const previewRect = preview.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const nextTop = preview.scrollTop + (targetRect.top - previewRect.top) - 24;

    preview.scrollTo({
      top: Math.max(nextTop, 0),
      behavior: "smooth",
    });
  } else {
    const scroller = document.scrollingElement || document.documentElement;
    const nextTop = scroller.scrollTop + target.getBoundingClientRect().top - 24;

    window.scrollTo({
      top: Math.max(nextTop, 0),
      behavior: "smooth",
    });
  }

  setActiveHeading(targetId);
});

preview.addEventListener("click", (event) => {
  const button = event.target.closest("[data-section-toggle='true']");
  if (!button) return;

  const section = button.closest(".doc-section");
  if (!section) return;

  const shouldCollapse = !section.classList.contains("is-collapsed");
  setSectionCollapsed(section, shouldCollapse);
  scheduleSyncActiveHeading();
});

toggleSourceButtons.forEach((button) => {
  button.addEventListener("click", () => {
    setSourceCollapsed(!isSourceCollapsed);
  });
});

toggleTocButtons.forEach((button) => {
  button.addEventListener("click", () => {
    setTocCollapsedState(!isTocCollapsed);
  });
});

if (tocExpandButton) {
  tocExpandButton.addEventListener("click", () => {
    setTocCollapsedState(false);
  });
}

if (tocJumpSelect) {
  tocJumpSelect.addEventListener("change", (e) => {
    const targetId = e.target.value;
    if (!targetId) return;
    
    const target = document.getElementById(targetId);
    if (!target || !preview.contains(target)) return;
    
    expandTocAncestors(targetId);
    expandAncestorSections(target);
    const scrollContainer = getReadingScrollContainer();

    if (scrollContainer === preview) {
      const previewRect = preview.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const nextTop = preview.scrollTop + (targetRect.top - previewRect.top) - 24;

      preview.scrollTo({
        top: Math.max(nextTop, 0),
        behavior: "smooth",
      });
    } else {
      const scroller = document.scrollingElement || document.documentElement;
      const nextTop = scroller.scrollTop + target.getBoundingClientRect().top - 24;

      window.scrollTo({
        top: Math.max(nextTop, 0),
        behavior: "smooth",
      });
    }

    setActiveHeading(targetId);
    tocJumpSelect.value = "";
  });
}

["dragenter", "dragover"].forEach((eventName) => {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.add("is-over");
  });
});

["dragleave", "drop"].forEach((eventName) => {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.remove("is-over");
  });
});

dropzone.addEventListener("drop", (event) => {
  const file = event.dataTransfer?.files?.[0];
  readFile(file);
});

preview.addEventListener("scroll", scheduleSyncActiveHeading, { passive: true });
window.addEventListener("scroll", scheduleSyncActiveHeading, { passive: true });
window.addEventListener("resize", scheduleSyncActiveHeading, { passive: true });

restoreSourceState();
restoreTocState();
appShell.classList.toggle("source-collapsed", isSourceCollapsed);
appShell.classList.toggle("toc-collapsed", isTocCollapsed);
syncToggleButtons();
render(markdownInput.value);
loadFromQuery();
