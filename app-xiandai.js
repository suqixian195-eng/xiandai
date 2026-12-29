// 现代汉语背诵思维导图与自测系统 · 核心引擎
// 科目配置见 SUBJECT；题型/单元/章节/题数均由本课程数据动态推导，勿写死其他课程数字。
(function () {
  const SUBJECT = { id: 'xiandai', name: '现代汉语', short: '现汉', page: 'xiandai.html' };
  const STORAGE_KEY = 'xiandai_study_v1'; // 历史键名，勿改：改名会丢已有学习记录
  const ONLINE_FALLBACK_URL = 'https://suqixian195-eng.github.io/xiandai/';

  const mindmapData = window.STUDY_DATA.mindmap || [];
  const focusMaps = window.STUDY_DATA.focusMaps || [];
  const questionTypes = window.STUDY_DATA.questionTypes || [];
  const allQuestions = [
    ...(window.STUDY_DATA.questionsPart1 || []),
    ...(window.STUDY_DATA.questionsPart2 || []),
    ...(window.STUDY_DATA.questionsPart3 || [])
  ];

  const CN_NUM = ['零','一','二','三','四','五','六','七','八','九','十'];
  const cnNum = n => CN_NUM[n] || String(n);
  const judgeAnswer = q => q.answer === true || q.answer === 'true' || q.answer === '对' || q.answer === '正确';
  const chapterMap = {};
  mindmapData.forEach(ch => { chapterMap[ch.id] = ch; });
  const focusMapById = {};
  focusMaps.forEach(fm => { focusMapById[fm.id] = fm; });
  const typeMap = {};
  questionTypes.forEach(t => { typeMap[t.id] = t; });

  // 为所有题目自动补全单元导图映射（显式标注优先，否则按章节+重点级别智能映射）
  function inferUnitForQuestion(q) {
    if (q.unit && focusMapById[q.unit]) return { unit: q.unit, branchIdx: typeof q.branchIdx === 'number' ? q.branchIdx : -1 };
    const fm = focusMaps.find(f => (f.chapters || []).includes(q.chapter));
    return { unit: fm ? fm.id : (focusMaps[0] && focusMaps[0].id), branchIdx: -1 };
  }


  allQuestions.forEach(q => {
    const inferred = inferUnitForQuestion(q);
    q._unit = inferred.unit;
    q._branchIdx = inferred.branchIdx;
  });

  // ================= 本地持久化状态 =================
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return {
      dark: false,
      memorized: {},
      results: {},
      starred: {}
    };
  }

  let state = loadState();
  function saveState() {
    state.updatedAt = Date.now(); try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
    updateWrongBadge();
  }

  // UI 运行态
  const ui = {
    view: 'mindmap',
    mmMode: 'focus',         // 'focus' | 'outline' | 'tree'
    focusUnitId: 'u0',
    highlightLeaf: -1,
    highlightChap: '',
    mmLevel: 'all',
    mmChapter: 'all',
    mmSearch: '',
    cloakMode: false,
    coverMode: false,
    revealedCovers: {},      // key => true（整条遮盖模式下的单项临时展开）
    collapsedChapters: {},

    quizType: 'all',
    quizUnit: 'all',
    quizPriority: 'all',
    quizChapter: 'all',
    quizStatus: 'all',
    quizSearch: '',
    quizView: 'single',
    quizList: [],
    quizIndex: 0,
    returnToQuiz: null,      // { qid, fromExam: bool }

    exam: null,
    examTimerId: null
  };

  // ================= 工具函数 =================
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), 2500);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function renderCloakText(raw) {
    const safe = escapeHtml(raw);
    return safe.replace(/\{\{(.+?)\}\}/g, '<span class="cloak-token" tabindex="0" title="点击显示/隐藏">$1</span>');
  }

  function renderLevelBadge(level) {
    if (level === 'red') return '<span class="badge-red">🔴 红色重点</span>';
    if (level === 'blue') return '<span class="badge-blue">🔵 蓝色次重点</span>';
    return '<span class="badge-normal">专题/常规</span>';
  }

  function levelMatches(itemLevel, filter) {
    if (filter === 'all') return true;
    if (filter === 'red') return itemLevel === 'red';
    if (filter === 'blue') return itemLevel === 'blue';
    if (filter === 'red-blue') return itemLevel === 'red' || itemLevel === 'blue';
    return true;
  }


  function normalizeText(s) {
    return String(s || '')
      .normalize('NFKC')
      .trim()
      .replace(/\s+/g, '')
      .replace(/[“”"'《》【】（）()、，,。；;：:？！?!「」]/g, '')
      .toLowerCase();
  }

  function updateWrongBadge() {
    const cnt = allQuestions.filter(q => state.results[q.id] && state.results[q.id].status === 'wrong').length;
    const badge = document.getElementById('nav-wrong-badge');
    if (!badge) return;
    badge.textContent = String(cnt);
    badge.classList.toggle('hidden', cnt === 0);
  }

  // 安全分享网址：基于相对路径基准，兼顾根域名与任意子路径（如子路径部署），绝不写死 origin + '/'
  async function sharePage() {
    const shareUrl = location.protocol === 'file:'
      ? ONLINE_FALLBACK_URL
      : location.href.split('#')[0];
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        showToast('已复制网址：' + shareUrl);
        return;
      }
    } catch (e) {}
    window.prompt('请复制以下网址分享给同学：', shareUrl);
  }

  // ================= 主题与导航初始化 =================
  function initTheme() {
    if (state.dark) document.body.classList.add('dark');
    const btn = document.getElementById('btn-theme');
    btn.textContent = state.dark ? '☀️' : '🌙';
    btn.addEventListener('click', () => {
      state.dark = !state.dark;
      document.body.classList.toggle('dark', state.dark);
      btn.textContent = state.dark ? '☀️' : '🌙';
      saveState();
    });
  }

  function updateReturnBanner() {
    const banner = document.getElementById('return-quiz-banner');
    if (!banner) return;
    if (ui.view === 'mindmap' && ui.returnToQuiz) {
      banner.classList.remove('hidden');
      document.getElementById('return-quiz-label').textContent =
        `正在回看 ${ui.returnToQuiz.qid} 相关导图知识点，复习完可一键返回原题继续作答`;
    } else {
      banner.classList.add('hidden');
    }
  }

  function switchView(viewName) {
    ui.view = viewName;
    document.querySelectorAll('.nav-tab').forEach(b => {
      b.classList.toggle('active', b.dataset.view === viewName);
    });
    document.querySelectorAll('.view-panel').forEach(p => {
      p.classList.toggle('active', p.id === 'view-' + viewName);
    });
    updateReturnBanner();
    if (viewName === 'mindmap') renderMindmap();
    if (viewName === 'quiz') { renderQuizTypes(); refreshQuizList(false); renderQuizStage(); }
    if (viewName === 'dashboard') renderDashboard();
  }

  function populateSelects() {
    const mmSel = document.getElementById('mm-chapter-select');
    const qSel = document.getElementById('quiz-chapter-filter');
    const uSel = document.getElementById('quiz-unit-filter');

    mindmapData.forEach(ch => {
      const opt1 = document.createElement('option');
      opt1.value = ch.id;
      opt1.textContent = `${ch.code}. ${ch.title}`;
      mmSel.appendChild(opt1);
      qSel.appendChild(opt1.cloneNode(true));
    });

    focusMaps.forEach(fm => {
      const opt = document.createElement('option');
      opt.value = fm.id;
      const cnt = getQuestionsForUnit(fm.id).length;
      opt.textContent = `${fm.tierLabel} · ${fm.title}（${cnt}题）`;
      uSel.appendChild(opt);
    });
  }

  // 统计每张单元导图关联题目数（精确匹配 _unit，保证每张图都有高相关题目可刷）
  function getQuestionsForUnit(unitId) {
    const exact = allQuestions.filter(q => q._unit === unitId);
    if (exact.length > 0) return exact;
    const fm = focusMapById[unitId];
    if (!fm) return [];
    return allQuestions.filter(q => fm.chapters.includes(q.chapter));
  }

  // ================= 模块一：背诵思维导图（三视图） =================
  function getFilteredMindmap() {
    const kw = ui.mmSearch.trim().toLowerCase();
    return mindmapData
      .filter(ch => ui.mmChapter === 'all' || ch.id === ui.mmChapter)
      .map(ch => {
        const branches = ch.branches.map((br, bIdx) => {
          const items = br.items
            .map((it, iIdx) => ({ ...it, key: `${ch.id}-${bIdx}-${iIdx}` }))
            .filter(it => {
              if (!levelMatches(it.level, ui.mmLevel)) return false;
              if (!kw) return true;
              const hay = (ch.title + ch.subtitle + ch.mnemonic + (ch.selfQuiz || '') + br.title + it.label + it.content).toLowerCase();
              return hay.includes(kw);
            });
          return { ...br, items };
        }).filter(br => br.items.length > 0);
        return { ...ch, branches };
      })
      .filter(ch => ch.branches.length > 0);
  }

  function updateMindmapProgress() {
    let total = 0, done = 0;
    mindmapData.forEach(ch => ch.branches.forEach((br, bi) => br.items.forEach((it, ii) => {
      total++;
      if (state.memorized[`${ch.id}-${bi}-${ii}`]) done++;
    })));
    document.getElementById('mm-progress-text').textContent = `背诵打卡：${done} / ${total}`;
  }

  function renderMindmap() {
    updateMindmapProgress();
    updateReturnBanner();
    const container = document.getElementById('mindmap-container');

    if (ui.mmMode === 'focus') {
      renderFocusMaps(container);
      return;
    }

    const data = getFilteredMindmap();
    if (data.length === 0) {
      container.innerHTML = '<div class="card"><p class="muted">当前筛选条件下没有匹配的知识点，请放宽重点分级或搜索词。</p></div>';
      return;
    }

    if (ui.mmMode === 'tree') {
      renderMindmapTree(container, data);
    } else {
      renderMindmapOutline(container, data);
    }
  }

  function renderFocusMaps(container) {
    const kw = ui.mmSearch.trim().toLowerCase();
    const filteredUnits = focusMaps.filter(fm => {
      if (ui.mmLevel === 'red' && fm.tier !== 'red') return false;
      if (ui.mmLevel === 'blue' && fm.tier !== 'blue') return false;
      if (ui.mmLevel === 'red-blue' && fm.tier === 'topic') return false;
      if (ui.mmChapter !== 'all' && !fm.chapters.includes(ui.mmChapter)) return false;
      if (kw) {
        const hay = (fm.title + fm.subtitle + fm.mnemonic + fm.selfQuiz + fm.branches.map(b => b.tag + b.prompt + b.answer + b.tip).join('')).toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    if (filteredUnits.length === 0) {
      container.innerHTML = `<div class="card"><p class="muted">当前筛选条件下没有匹配的 ${focusMaps.length} 单元聚焦导图，可切换回「全部考点」或「${mindmapData.length}章全量细目」。</p></div>`;
      return;
    }

    if (!filteredUnits.some(f => f.id === ui.focusUnitId)) {
      ui.focusUnitId = filteredUnits[0].id;
    }
    const curIdx = filteredUnits.findIndex(f => f.id === ui.focusUnitId);
    const cur = filteredUnits[curIdx];
    const unitQs = getQuestionsForUnit(cur.id);
    const prevUnit = filteredUnits[(curIdx - 1 + filteredUnits.length) % filteredUnits.length];
    const nextUnit = filteredUnits[(curIdx + 1) % filteredUnits.length];

    const groupsMeta = [
      { key: 'red', label: `🔴 红色重点（${filteredUnits.filter(fm => fm.tier === 'red').length}张）` },
      { key: 'blue', label: `🔵 蓝色次重点（${filteredUnits.filter(fm => fm.tier === 'blue').length}张）` },
      { key: 'topic', label: `🌿 专题梳理（${filteredUnits.filter(fm => fm.tier === 'topic').length}张）` }
    ];

    const sidebarHtml = groupsMeta.map(g => {
      const list = filteredUnits.filter(fm => fm.tier === g.key);
      if (!list.length) return '';
      return `
        <div class="focus-group">
          <div class="focus-group-title tier-${g.key}">${g.label}</div>
          ${list.map(fm => `
            <button class="focus-nav-btn tier-${fm.tier} ${fm.id === cur.id ? 'active' : ''}" data-select-unit="${fm.id}">
              <span>${escapeHtml(fm.title)}</span>
              <span class="focus-nav-cnt">${getQuestionsForUnit(fm.id).length}题</span>
            </button>
          `).join('')}
        </div>
      `;
    }).join('');

    const mobileSelectHtml = `
      <div class="focus-mobile-select">
        <select class="select-input" style="width:100%" id="mobile-unit-select" aria-label="切换单元导图">
          ${filteredUnits.map(fm => `<option value="${fm.id}" ${fm.id === cur.id ? 'selected' : ''}>${fm.tierLabel} · ${fm.title}（${getQuestionsForUnit(fm.id).length}题）</option>`).join('')}
        </select>
      </div>
    `;

    const tierBadge = cur.tier === 'red'
      ? '<span class="badge-red">🔴 红色重点 · ' + cur.index + '</span>'
      : cur.tier === 'blue'
        ? '<span class="badge-blue">🔵 蓝色次重点 · ' + cur.index + '</span>'
        : '<span class="badge-green">🌿 专题梳理 · ' + cur.index + '</span>';

    container.innerHTML = `
      <div class="focus-layout">
        <aside class="focus-sidebar">${sidebarHtml}</aside>
        <div>
          ${mobileSelectHtml}
          <article class="focus-card tier-${cur.tier}">
            <div class="focus-card-head">
              <div>
                ${tierBadge}
                <h2>${escapeHtml(cur.title)}</h2>
                <p class="muted">${escapeHtml(cur.subtitle)}</p>
              </div>
              <div class="q-actions">
                <button class="primary-btn ${cur.tier === 'red' ? 'red-btn' : cur.tier === 'blue' ? 'blue-btn' : ''}" data-practice-unit="${cur.id}">
                  📝 练本图 ${unitQs.length} 题
                </button>
              </div>
            </div>

            <div class="mnemonic-banner" style="margin:14px 0;border-radius:10px;border:1px dashed var(--border)">
              💡 背诵诀：${escapeHtml(String(cur.mnemonic).replace(/^口诀：/, ''))}
            </div>

            <div class="focus-tree-wrap">
              <div class="focus-root-pill">${SUBJECT.name}<br>${escapeHtml(cur.title)}</div>
              <div class="focus-branches">
                ${cur.branches.map((br, bIdx) => {
                  const covKey = `f-${cur.id}-${bIdx}`;
                  const isHidden = ui.coverMode && !ui.revealedCovers[covKey];
                  const isHL = ui.highlightLeaf === bIdx;
                  return `
                    <div class="focus-leaf ${isHL ? 'highlight-pulse' : ''}" id="focus-leaf-${bIdx}">
                      <div class="focus-leaf-head">
                        <span class="${cur.tier === 'red' ? 'badge-red' : cur.tier === 'blue' ? 'badge-blue' : 'badge-green'}">${escapeHtml(br.tag)}</span>
                        <span class="focus-leaf-prompt">${escapeHtml(br.prompt)}</span>
                        <button class="mem-check" data-toggle-cover="${covKey}">${isHidden ? '揭晓' : '遮盖'}</button>
                      </div>
                      ${isHidden
                        ? `<div class="node-content covered" style="margin-top:8px" data-toggle-cover="${covKey}">已遮盖答案，请先口述复述，点击此处揭晓 ▾</div>`
                        : `<div class="focus-leaf-body">
                             <p class="focus-leaf-answer">${renderCloakText(br.answer)}</p>
                             <p class="focus-leaf-tip">${escapeHtml(br.tip)}</p>
                           </div>`
                      }
                    </div>
                  `;
                }).join('')}
              </div>
            </div>

            <div class="self-quiz-box">
              <strong>合卷自问</strong>
              <span>${escapeHtml(cur.selfQuiz)}</span>
            </div>

            <div class="focus-pager">
              <button class="ghost-btn" data-select-unit="${prevUnit.id}">← 上一张：${escapeHtml(prevUnit.title)}</button>
              <span class="muted">${curIdx + 1} / ${filteredUnits.length}</span>
              <button class="ghost-btn" data-select-unit="${nextUnit.id}">下一张：${escapeHtml(nextUnit.title)} →</button>
            </div>
          </article>
        </div>
      </div>
    `;

    if (ui.highlightLeaf >= 0) {
      const targetEl = document.getElementById('focus-leaf-' + ui.highlightLeaf);
      if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      ui.highlightLeaf = -1;
    }
  }

  function renderMindmapOutline(container, data) {
    container.innerHTML = data.map(ch => {
      const collapsed = !!ui.collapsedChapters[ch.id];
      const redCnt = ch.branches.reduce((a, b) => a + b.items.filter(i => i.level === 'red').length, 0);
      const blueCnt = ch.branches.reduce((a, b) => a + b.items.filter(i => i.level === 'blue').length, 0);
      const chapQs = allQuestions.filter(q => q.chapter === ch.id).length;
      const isHL = ui.highlightChap === ch.id;
      return `
        <article class="chapter-card ${collapsed ? 'collapsed' : ''} ${isHL ? 'highlight-pulse' : ''}" id="chap-card-${ch.id}" data-chap="${ch.id}">
          <div class="chapter-head" data-toggle-chap="${ch.id}">
            <div class="chapter-title-wrap">
              <span class="chapter-code" style="background:${ch.color}">${ch.code}</span>
              <div>
                <h3>${escapeHtml(ch.title)}</h3>
                <p>${escapeHtml(ch.subtitle)}</p>
              </div>
            </div>
            <div class="chapter-badges">
              ${redCnt ? `<span class="badge-red">🔴 ${redCnt} 重点</span>` : ''}
              ${blueCnt ? `<span class="badge-blue">🔵 ${blueCnt} 次重点</span>` : ''}
              <button class="primary-btn sm-btn" data-practice-chap="${ch.id}">📝 练本章 ${chapQs} 题</button>
              <span class="ghost-btn">${collapsed ? '展开 ▾' : '收起 ▴'}</span>
            </div>
          </div>
          <div class="mnemonic-banner">💡 ${escapeHtml(ch.mnemonic)}</div>
          <div class="chapter-body">
            ${ch.branches.map(br => `
              <div class="branch-block">
                <h4 class="branch-heading">${escapeHtml(br.title)}</h4>
                <div class="node-grid">
                  ${br.items.map(it => {
                    const isMem = !!state.memorized[it.key];
                    const isCovered = ui.coverMode && !ui.revealedCovers[it.key];
                    return `
                      <div class="node-item level-${it.level} ${isMem ? 'memorized' : ''}">
                        <div class="node-top">
                          <span class="node-label">
                            ${it.level === 'red' ? '🔴' : it.level === 'blue' ? '🔵' : '⚪'}
                            ${escapeHtml(it.label)}
                          </span>
                          <div class="node-top-actions">
                            <button class="mem-check" data-toggle-cover="${it.key}">${isCovered ? '揭晓' : '遮盖'}</button>
                            <button class="mem-check ${isMem ? 'done' : ''}" data-mem="${it.key}">
                              ${isMem ? '✓ 已背会' : '标记已背'}
                            </button>
                          </div>
                        </div>
                        ${isCovered
                          ? `<div class="node-content covered" data-toggle-cover="${it.key}">已遮盖，先试着口述，点击揭晓 ▾</div>`
                          : `<div class="node-content">${renderCloakText(it.content)}</div>`
                        }
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            `).join('')}
            ${ch.selfQuiz ? `<div class="self-quiz-box" style="margin-bottom:0"><strong>🎯</strong><span>${escapeHtml(ch.selfQuiz)}</span></div>` : ''}
          </div>
        </article>
      `;
    }).join('');

    if (ui.highlightChap) {
      const target = document.getElementById('chap-card-' + ui.highlightChap);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      ui.highlightChap = '';
    }
  }

  function renderMindmapTree(container, data) {
    container.innerHTML = `
      <div class="tree-canvas-wrap">
        <div class="mindtree-root">
          <div class="mt-center">
            <h3>${SUBJECT.name}<br>核心脑图</h3>
            <p>🔴 重点 · 🔵 次重点<br>点击节点可收展</p>
          </div>
          <div class="mt-chapters">
            ${data.map(ch => {
              const collapsed = !!ui.collapsedChapters[ch.id];
              return `
                <div class="mt-chapter-row">
                  <div class="mt-chap-node" style="background:${ch.color}" data-toggle-chap="${ch.id}">
                    <strong>${ch.code} · ${escapeHtml(ch.title)}</strong>
                    <small>${collapsed ? '▶ 点击展开分支' : '▼ 点击收起分支'}</small>
                  </div>
                  ${collapsed ? '' : `
                    <div class="mt-branches">
                      ${ch.branches.map(br => `
                        <div class="mt-branch-group">
                          <span class="mt-branch-title">${escapeHtml(br.title)}</span>
                          <div class="mt-leaves">
                            ${br.items.map(it => `
                              <div class="mt-leaf level-${it.level}">
                                <b>${it.level === 'red' ? '🔴' : it.level === 'blue' ? '🔵' : '⚪'} ${escapeHtml(it.label)}：</b>
                                <span>${renderCloakText(it.content)}</span>
                              </div>
                            `).join('')}
                          </div>
                        </div>
                      `).join('')}
                    </div>
                  `}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  }

  function exportMindmapMarkdown() {
    let md = `# ${SUBJECT.name}学习要点 · 红蓝分级背诵思维导图\n\n`;
    md += '> 图例：🔴 红色重点 | 🔵 蓝色次重点 | ⚪ 基础脉络\n\n';
    mindmapData.forEach(ch => {
      md += `## ${ch.code}. ${ch.title}\n`;
      md += `> ${ch.mnemonic}\n\n`;
      ch.branches.forEach(br => {
        md += `### ${br.title}\n`;
        br.items.forEach(it => {
          const mark = it.level === 'red' ? '🔴' : it.level === 'blue' ? '🔵' : '⚪';
          const clean = it.content.replace(/\{\{(.+?)\}\}/g, '**$1**');
          md += `- ${mark} **${it.label}**：${clean}\n`;
        });
        md += '\n';
      });
      if (ch.selfQuiz) md += `> ${ch.selfQuiz}\n\n`;
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${SUBJECT.name}重点背诵思维导图.md`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('已导出 Markdown 脑图文件（可直接导入 XMind / Markmap）');
  }

  // ================= 模块二：自测题库 =================
  function renderQuizTypes() {
    const grid = document.getElementById('quiz-type-grid');
    const allDone = Object.keys(state.results).length;
    const cards = [
      {
        id: 'all',
        name: `全部${cnNum(questionTypes.length)}大题型`,
        total: allQuestions.length,
        red: allQuestions.filter(q => q.priority === 'red').length,
        blue: allQuestions.filter(q => q.priority === 'blue').length,
        done: allDone
      },
      ...questionTypes.map(t => {
        const list = allQuestions.filter(q => q.type === t.id);
        return {
          id: t.id,
          name: t.name,
          total: list.length,
          red: list.filter(q => q.priority === 'red').length,
          blue: list.filter(q => q.priority === 'blue').length,
          done: list.filter(q => state.results[q.id]).length
        };
      })
    ];

    grid.innerHTML = cards.map(c => `
      <button class="type-card ${ui.quizType === c.id ? 'active' : ''}" data-qtype="${c.id}">
        <div class="type-card-top">
          <strong>${c.name}</strong>
          <span class="type-count">${c.done}/${c.total}</span>
        </div>
        <div class="type-card-meta">
          <span>🔴 ${c.red}</span>
          <span>🔵 ${c.blue}</span>
          <span>⚪ ${c.total - c.red - c.blue}</span>
        </div>
      </button>
    `).join('');
  }

  function refreshQuizList(resetIndex = true) {
    const kw = ui.quizSearch.trim().toLowerCase();
    ui.quizList = allQuestions.filter(q => {
      if (ui.quizType !== 'all' && q.type !== ui.quizType) return false;
      if (ui.quizUnit !== 'all' && q._unit !== ui.quizUnit) return false;
      if (!levelMatches(q.priority, ui.quizPriority)) return false;
      if (ui.quizChapter !== 'all' && q.chapter !== ui.quizChapter) return false;
      const res = state.results[q.id];
      if (ui.quizStatus === 'todo' && res) return false;
      if (ui.quizStatus === 'wrong' && (!res || res.status !== 'wrong')) return false;
      if (ui.quizStatus === 'starred' && !state.starred[q.id]) return false;
      if (kw) {
        const hay = (q.id + q.question + (q.answer || '') + (q.explanation || '') + (q.options || []).join(' ') + (q.keyPoints || []).join(' ') + ((typeMap[q.type] || {}).name || '') + ((chapterMap[q.chapter] || {}).title || '') + ((focusMapById[q._unit] || {}).title || '')).toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
    if (resetIndex || ui.quizIndex >= ui.quizList.length) ui.quizIndex = 0;
  }

  function buildQuestionCardHtml(q, idx, total, isExam = false) {
    const tInfo = typeMap[q.type] || { name: q.type };
    const chInfo = chapterMap[q.chapter] || { title: '' };
    const fmInfo = focusMapById[q._unit];
    const saved = isExam ? (ui.exam.answers[q.id] || null) : (state.results[q.id] || null);
    const globalRes = state.results[q.id] || null;
    const isStar = !!state.starred[q.id];

    let interactiveHtml = '';
    if (q.type === 'single') {
      interactiveHtml = `
        <div class="options-list">
          ${q.options.map(opt => {
            const letter = opt.charAt(0);
            let cls = 'opt-btn';
            if (saved) {
              if (isExam && !ui.exam.submitted) {
                if (saved.userAnswer === letter) cls += ' selected';
              } else {
                if (letter === q.answer) cls += ' correct';
                else if (saved.userAnswer === letter) cls += ' wrong';
              }
            }
            return `<button class="${cls}" data-action="pick-single" data-qid="${q.id}" data-val="${letter}" data-exam="${isExam ? 1 : 0}">${escapeHtml(opt)}</button>`;
          }).join('')}
        </div>
      `;
    } else if (q.type === 'multi') {
      const picked = saved && Array.isArray(saved.userAnswer) ? saved.userAnswer : [];
      const done = saved && saved.status && (!isExam || ui.exam.submitted);
      interactiveHtml = `<div class="options-list">${q.options.map(opt=>{const L=opt.charAt(0);let cls='opt-btn';
        if(done){ if(q.answer.includes(L)) cls+=' correct'; else if(picked.includes(L)) cls+=' wrong'; }
        else if(picked.includes(L)) cls+=' selected';
        return `<button class="${cls}" data-action="toggle-multi" data-qid="${q.id}" data-val="${L}" data-exam="${isExam?1:0}">${picked.includes(L)?'☑':'☐'} ${escapeHtml(opt)}</button>`;}).join('')}</div>
        ${!isExam?`<div class="q-actions"><button class="primary-btn" data-action="check-multi" data-qid="${q.id}">提交判分（多选少选错选均不得分）</button></div>`:''}`;
    } else if (q.type === 'judge') {
      const pairs = [{ val: 'true', text: '✓ 正确' }, { val: 'false', text: '✗ 错误' }];
      interactiveHtml = `
        <div class="options-list" style="flex-direction:row;flex-wrap:wrap">
          ${pairs.map(p => {
            let cls = 'opt-btn';
            if (saved) {
              if (isExam && !ui.exam.submitted) {
                if (String(saved.userAnswer) === p.val) cls += ' selected';
              } else {
                if (String(judgeAnswer(q)) === p.val) cls += ' correct';
                else if (String(saved.userAnswer) === p.val) cls += ' wrong';
              }
            }
            return `<button class="${cls}" style="flex:1;min-width:150px;text-align:center" data-action="pick-judge" data-qid="${q.id}" data-val="${p.val}" data-exam="${isExam ? 1 : 0}">${p.text}</button>`;
          }).join('')}
        </div>
      `;
    } else if (q.type === 'blank') {
      const vals = (saved && Array.isArray(saved.userAnswer)) ? saved.userAnswer : q.blanks.map(() => '');
      const showCheck = saved && (!isExam || ui.exam.submitted);
      interactiveHtml = `
        <div class="blank-inputs">
          ${q.blanks.map((acceptList, bIdx) => {
            const v = vals[bIdx] || '';
            let st = '';
            if (showCheck) {
              const ok = acceptList.some(a => normalizeText(a) === normalizeText(v));
              st = ok ? 'ok' : 'bad';
            }
            return `
              <div class="blank-field ${st}">
                <label>空 ${bIdx + 1}</label>
                <input type="text" data-blank-qid="${q.id}" data-bidx="${bIdx}" data-exam="${isExam ? 1 : 0}" value="${escapeHtml(v)}" placeholder="请输入答案…">
              </div>
            `;
          }).join('')}
        </div>
        ${!isExam ? `
          <div class="q-actions">
            <button class="primary-btn" data-action="check-blank" data-qid="${q.id}">提交判分</button>
          </div>
        ` : ''}
      `;
    } else {
      const draft = saved && typeof saved.userAnswer === 'string' ? saved.userAnswer : '';
      interactiveHtml = `
        <textarea class="subj-textarea" data-subj-qid="${q.id}" data-exam="${isExam ? 1 : 0}" placeholder="在此输入你的作答思路或背诵默写（也可直接点击下方核对参考答案与采分点）…">${escapeHtml(draft)}</textarea>
        ${!isExam ? `
          <div class="q-actions">
            <button class="primary-btn" data-action="reveal-subj" data-qid="${q.id}">核对参考答案与采分点</button>
          </div>
        ` : ''}
      `;
    }

    const showAnswerPanel = !isExam
      ? (saved && (q.type === 'single' || q.type === 'multi' || q.type === 'judge' || q.type === 'blank' || saved.revealed))
      : (ui.exam && ui.exam.submitted);

    let answerPanelHtml = '';
    if (showAnswerPanel) {
      let ansStr = '';
      if (q.type === 'single' || q.type === 'multi') ansStr = `正确答案：<strong>${q.answer}</strong>`;
      else if (q.type === 'judge') ansStr = `正确答案：<strong>${judgeAnswer(q) ? '正确 ✓' : '错误 ✗'}</strong>`;
      else if (q.type === 'blank') ansStr = '参考答案：' + q.blanks.map((b, i) => `空${i + 1}：<strong>${escapeHtml(b.join(' / '))}</strong>`).join(' ； ');
      else ansStr = q.answer;

      const kpChecked = (saved && saved.kpChecked) ? saved.kpChecked : [];
      const kpHtml = (q.keyPoints && q.keyPoints.length) ? `
        <div class="keypoints-box">
          <strong>核心采分点自检（勾选你答对的要点）：</strong>
          ${q.keyPoints.map((kp, kIdx) => `
            <label class="kp-item">
              <input type="checkbox" data-kp-qid="${q.id}" data-kidx="${kIdx}" data-exam="${isExam ? 1 : 0}" ${kpChecked.includes(kIdx) ? 'checked' : ''}>
              <span>${escapeHtml(kp)}</span>
            </label>
          `).join('')}
        </div>
      ` : '';

      // 填空题 + 所有主观题均支持“已掌握 / 待巩固”二次纠偏
      const allowManualOverride = q.type === 'blank' || !!q.keyPoints;
      const statusTag = globalRes
        ? (globalRes.status === 'ok'
            ? '<span class="badge-green">✅ 已掌握</span>'
            : globalRes.status === 'wrong'
              ? '<span class="badge-red">📌 待巩固（已入错题本）</span>'
              : '')
        : '';

      const rateButtonsHtml = allowManualOverride ? `
        <div class="self-rate-row">
          <span class="muted">${q.type === 'blank' ? '同义表达二次纠偏：' : '自评/纠偏：'}</span>
          <button class="ghost-btn ${globalRes && globalRes.status === 'ok' ? 'done-ok' : ''}" data-action="rate-override" data-qid="${q.id}" data-rate="ok" data-exam="${isExam ? 1 : 0}">✅ ${globalRes && globalRes.status === 'wrong' ? '改为已掌握' : '已掌握'}</button>
          <button class="ghost-btn ${globalRes && globalRes.status === 'wrong' ? 'done-bad' : ''}" data-action="rate-override" data-qid="${q.id}" data-rate="wrong" data-exam="${isExam ? 1 : 0}">📌 ${globalRes && globalRes.status === 'ok' ? '改为待巩固' : '待巩固（入错题本）'}</button>
        </div>
      ` : '';

      const recallLabel = fmInfo
        ? (q._branchIdx >= 0 && fmInfo.branches[q._branchIdx]
            ? `${fmInfo.title} · ${fmInfo.branches[q._branchIdx].tag}`
            : fmInfo.title)
        : (chInfo.title || '对应导图');

      const rawExpl = String(q.explanation || '').trim();
      const explText = (!rawExpl || /见上|见复习|见提纲|见手册|采分点见keyPoints|多选须全对，见|按采分点逐条默写|先原理、后结合材料/.test(rawExpl)) ? '点下方「AI 讲解」看详细解析' : rawExpl;
      answerPanelHtml = `
        <div class="answer-panel">
          <div class="answer-panel-head">
            <h4>📖 参考答案与精解</h4>
            ${statusTag}
          </div>
          <div class="answer-text">${ansStr}</div>
          ${kpHtml}
          <div class="explanation-box">💡 解析：${escapeHtml(explText)}</div>
          <div class="ai-explain-row">
            <button class="ghost-btn" data-action="ai-explain" data-qid="${q.id}">🤖 AI 讲解</button>
            <div class="ai-explain-box" id="ai-explain-${q.id}" style="display:none"></div>
          </div>
          <div class="answer-footer-bar">
            <button class="ghost-btn" data-action="back-to-map" data-qid="${q.id}" data-exam="${isExam ? 1 : 0}">
              🗺️ 回看导图 · ${escapeHtml(recallLabel)}
            </button>
            ${rateButtonsHtml}
          </div>
        </div>
      `;
    }

    return `
      <article class="question-card priority-${q.priority}" data-qcard="${q.id}">
        <div class="q-header">
          <div class="q-tags">
            <span class="q-id">${idx + 1} / ${total} · ${q.id}</span>
            <span class="badge-normal">${tInfo.name}</span>
            ${renderLevelBadge(q.priority)}
            <span class="muted">${escapeHtml(fmInfo ? fmInfo.title : (chInfo.title || ''))}</span>
          </div>
          ${!isExam ? `
            <button class="ghost-btn" data-action="toggle-star" data-qid="${q.id}">
              ${isStar ? '⭐ 已收藏' : '☆ 收藏'}
            </button>
          ` : ''}
        </div>
        <div class="q-body">${q.question}</div>
        ${interactiveHtml}
        ${answerPanelHtml}
      </article>
    `;
  }

  function renderQuizStage() {
    const stage = document.getElementById('quiz-stage');
    if (ui.quizList.length === 0) {
      stage.innerHTML = `<div class="card"><p class="muted">当前筛选条件下暂无题目，点击「↺ 重置」即可查看全部 ${allQuestions.length} 道题。</p></div>`;
      return;
    }

    if (ui.quizView === 'list') {
      stage.innerHTML = ui.quizList.map((q, idx) =>
        buildQuestionCardHtml(q, idx, ui.quizList.length, false)
      ).join('');
      return;
    }

    const q = ui.quizList[ui.quizIndex];
    const dotsHtml = ui.quizList.map((item, i) => {
      const r = state.results[item.id];
      let cls = 'q-dot';
      if (i === ui.quizIndex) cls += ' current';
      else if (r && r.status === 'ok') cls += ' done-ok';
      else if (r && r.status === 'wrong') cls += ' done-bad';
      return `<button class="${cls}" data-jump="${i}">${i + 1}</button>`;
    }).join('');

    stage.innerHTML = `
      ${buildQuestionCardHtml(q, ui.quizIndex, ui.quizList.length, false)}
      <div class="card pager-bar">
        <button class="ghost-btn" id="btn-prev-q" ${ui.quizIndex === 0 ? 'disabled' : ''}>← 上一题</button>
        <div class="q-dots">${dotsHtml}</div>
        <button class="primary-btn" id="btn-next-q" ${ui.quizIndex >= ui.quizList.length - 1 ? 'disabled' : ''}>下一题 →</button>
      </div>
    `;
  }

  // 从导图直接进入对应单元或章节刷题
  function practiceUnit(unitId) {
    ui.quizType = 'all';
    ui.quizUnit = unitId;
    ui.quizPriority = 'all';
    ui.quizChapter = 'all';
    ui.quizStatus = 'all';
    ui.quizSearch = '';
    ui.quizView = 'single';
    syncQuizFilterControls();
    refreshQuizList(true);
    switchView('quiz');
    const fm = focusMapById[unitId];
    showToast(`已进入「${fm ? fm.title : unitId}」专项刷题（共 ${ui.quizList.length} 题）`);
  }

  function practiceChapter(chapId) {
    ui.quizType = 'all';
    ui.quizUnit = 'all';
    ui.quizPriority = 'all';
    ui.quizChapter = chapId;
    ui.quizStatus = 'all';
    ui.quizSearch = '';
    ui.quizView = 'single';
    syncQuizFilterControls();
    refreshQuizList(true);
    switchView('quiz');
    const ch = chapterMap[chapId];
    showToast(`已进入「${ch ? ch.title : chapId}」章节刷题（共 ${ui.quizList.length} 题）`);
  }

  function syncQuizFilterControls() {
    document.getElementById('quiz-unit-filter').value = ui.quizUnit;
    document.getElementById('quiz-priority-filter').value = ui.quizPriority;
    document.getElementById('quiz-chapter-filter').value = ui.quizChapter;
    document.getElementById('quiz-status-filter').value = ui.quizStatus;
    document.getElementById('quiz-search').value = ui.quizSearch;
    document.querySelectorAll('.quiz-view-btn').forEach(b => b.classList.toggle('active', b.dataset.qview === ui.quizView));
  }

  // 做题页点击“回看导图”精准定位
  function jumpBackToMap(qid, fromExam) {
    const q = allQuestions.find(x => x.id === qid);
    if (!q) return;
    ui.returnToQuiz = { qid, fromExam };
    ui.mmMode = 'focus';
    ui.mmLevel = 'all';
    ui.mmChapter = 'all';
    ui.mmSearch = '';
    ui.focusUnitId = q._unit || 'u0';
    ui.highlightLeaf = q._branchIdx >= 0 ? q._branchIdx : 0;
    ui.coverMode = false;
    document.getElementById('btn-cover-toggle').classList.remove('active-toggle');
    document.getElementById('btn-cover-toggle').textContent = '🙈 整条遮盖背诵';
    document.getElementById('mm-chapter-select').value = 'all';
    document.getElementById('mm-search').value = '';
    document.querySelectorAll('.mm-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === 'focus'));
    document.querySelectorAll('.priority-pill').forEach(b => b.classList.toggle('active', b.dataset.level === 'all'));
    switchView('mindmap');
  }

  // ================= 模块三：全真模拟考场 =================
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function pickWeighted(pool, count) {
    const red = shuffle(pool.filter(q => q.priority === 'red'));
    const blue = shuffle(pool.filter(q => q.priority === 'blue'));
    const norm = shuffle(pool.filter(q => q.priority === 'normal'));
    return [...red, ...blue, ...norm].slice(0, count);
  }

  function startExam(preset) {
    let picked = [];
    let minutes = 45;
    let title = `标准综合仿真卷（${cnNum(questionTypes.length)}大题型全覆盖）`;

    if (preset === 'full') {
      const plan = [['single', 7], ['multi', 5], ['judge', 5], ['short', 3], ['material', 2]];
      plan.forEach(([t, n]) => picked.push(...pickWeighted(allQuestions.filter(q => q.type === t), n)));
    } else if (preset === 'redblue') {
      title = '红色重点冲刺卷（核心高频精选）';
      minutes = 35;
      const rb = allQuestions.filter(q => q.priority === 'red' || q.priority === 'blue');
      const plan = [['single', 6], ['multi', 4], ['judge', 4], ['short', 2], ['material', 2]];
      plan.forEach(([t, n]) => picked.push(...shuffle(rb.filter(q => q.type === t)).slice(0, n)));
    } else if (preset === 'nine') {
      title = `${cnNum(questionTypes.length)}题精华小测（${cnNum(questionTypes.length)}大题型各 1 题）`;
      minutes = 15;
      questionTypes.forEach(t => {
        const one = pickWeighted(allQuestions.filter(q => q.type === t.id), 1);
        picked.push(...one);
      });
    } else {
      title = '客观题极速摸底卷（单选+多选+判断）';
      minutes = 15;
      picked.push(...pickWeighted(allQuestions.filter(q => q.type === 'single'), 8));
      picked.push(...pickWeighted(allQuestions.filter(q => q.type === 'judge'), 6));
      picked.push(...pickWeighted(allQuestions.filter(q => q.type === 'multi'), 6));
    }

    ui.exam = {
      title,
      questions: picked,
      answers: {},
      remainingSec: minutes * 60,
      submitted: false
    };

    document.getElementById('exam-setup').classList.add('hidden');
    document.getElementById('exam-result').classList.add('hidden');
    document.getElementById('exam-active').classList.remove('hidden');
    document.getElementById('exam-title-label').textContent = title;
    document.getElementById('exam-count-label').textContent = `共 ${picked.length} 题`;

    clearInterval(ui.examTimerId);
    updateExamTimerDisplay();
    ui.examTimerId = setInterval(() => {
      if (!ui.exam || ui.exam.submitted) return;
      ui.exam.remainingSec--;
      updateExamTimerDisplay();
      if (ui.exam.remainingSec <= 0) submitExam();
    }, 1000);

    renderExamQuestions();
  }

  function updateExamTimerDisplay() {
    const s = Math.max(0, ui.exam.remainingSec);
    const m = String(Math.floor(s / 60)).padStart(2, '0');
    const sec = String(s % 60).padStart(2, '0');
    document.getElementById('exam-timer').textContent = `${m}:${sec}`;
  }

  function renderExamQuestions() {
    const listEl = document.getElementById('exam-questions-list');
    listEl.innerHTML = ui.exam.questions.map((q, idx) =>
      buildQuestionCardHtml(q, idx, ui.exam.questions.length, true)
    ).join('');
  }

  function submitExam() {
    if (!ui.exam || ui.exam.submitted) return;
    ui.exam.submitted = true;
    clearInterval(ui.examTimerId);

    let objTotal = 0, objCorrect = 0, subjTotal = 0;
    const wrongIds = [];

    ui.exam.questions.forEach(q => {
      const ans = ui.exam.answers[q.id];
      if (q.type === 'single' || q.type === 'multi' || q.type === 'judge' || q.type === 'blank') {
        objTotal++;
        let isOk = false;
        if (q.type === 'single' && ans && ans.userAnswer === q.answer) isOk = true;
        if (q.type === 'multi' && ans && Array.isArray(ans.userAnswer) && [...ans.userAnswer].sort().join('') === q.answer) isOk = true;
        if (q.type === 'judge' && ans && String(ans.userAnswer) === String(judgeAnswer(q))) isOk = true;
        if (q.type === 'blank' && ans && Array.isArray(ans.userAnswer)) {
          isOk = q.blanks.every((accept, i) =>
            accept.some(a => normalizeText(a) === normalizeText(ans.userAnswer[i]))
          );
        }
        if (isOk) {
          objCorrect++;
          state.results[q.id] = { status: 'ok', userAnswer: ans ? ans.userAnswer : null };
        } else {
          wrongIds.push(q.id);
          state.results[q.id] = { status: 'wrong', userAnswer: ans ? ans.userAnswer : null };
        }
      } else {
        subjTotal++;
      }
    });
    saveState();

    const rate = objTotal ? Math.round((objCorrect / objTotal) * 100) : 100;
    const resEl = document.getElementById('exam-result');
    resEl.classList.remove('hidden');
    resEl.innerHTML = `
      <div class="card">
        <div class="section-head">
          <div>
            <h2>📋 模拟考评估报告 · ${escapeHtml(ui.exam.title)}</h2>
            <p class="muted">客观题已自动判分并同步错题本；主观题可对照采分点自评并一键回看导图。</p>
          </div>
          <button class="primary-btn" id="btn-back-exam-setup">返回选择新试卷</button>
        </div>
        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-label">客观题正确率</div>
            <div class="stat-value" style="color:${rate >= 80 ? 'var(--green)' : 'var(--red)'}">${rate}%</div>
            <div class="stat-sub">答对 ${objCorrect} / ${objTotal} 题</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">主观综合题</div>
            <div class="stat-value">${subjTotal} 题</div>
            <div class="stat-sub">下方已全部展开参考答案与采分点</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">新收录错题</div>
            <div class="stat-value" style="color:var(--red)">${wrongIds.length} 题</div>
            <div class="stat-sub">已自动加入错题本，重做答对自动移出</div>
          </div>
        </div>
      </div>
    `;
    renderExamQuestions();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ================= 模块四：进度看板与错题本 =================
  function renderDashboard() {
    let memTotal = 0, memDone = 0, redMemTotal = 0, redMemDone = 0;
    mindmapData.forEach(ch => ch.branches.forEach((br, bi) => br.items.forEach((it, ii) => {
      memTotal++;
      const k = `${ch.id}-${bi}-${ii}`;
      if (state.memorized[k]) memDone++;
      if (it.level === 'red') {
        redMemTotal++;
        if (state.memorized[k]) redMemDone++;
      }
    })));

    const doneQ = Object.keys(state.results).length;
    const okQ = Object.values(state.results).filter(r => r.status === 'ok').length;
    const wrongList = allQuestions.filter(q => state.results[q.id] && state.results[q.id].status === 'wrong');

    document.getElementById('dash-summary').innerHTML = `
      <div class="stat-card">
        <div class="stat-label">脑图总背诵进度</div>
        <div class="stat-value">${memDone} / ${memTotal}</div>
        <div class="stat-sub">完成率 ${Math.round(memDone / Math.max(1, memTotal) * 100)}%</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">🔴 红色重点背诵</div>
        <div class="stat-value" style="color:var(--red)">${redMemDone} / ${redMemTotal}</div>
        <div class="stat-sub">核心必背要点攻克进度</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">题库已刷题量</div>
        <div class="stat-value" style="color:var(--blue)">${doneQ} / ${allQuestions.length}</div>
        <div class="stat-sub">掌握正确率 ${doneQ ? Math.round(okQ / doneQ * 100) : 0}%</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">📌 当前错题本</div>
        <div class="stat-value" style="color:var(--amber)">${wrongList.length} 题</div>
        <div class="stat-sub">重做答对后自动移出</div>
      </div>
    `;

    document.getElementById('dash-type-bars').innerHTML = questionTypes.map(t => {
      const list = allQuestions.filter(q => q.type === t.id);
      const ok = list.filter(q => state.results[q.id] && state.results[q.id].status === 'ok').length;
      const pct = Math.round(ok / Math.max(1, list.length) * 100);
      return `
        <div class="bar-row">
          <span>${t.short}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
          <span class="muted" style="text-align:right">${ok}/${list.length} (${pct}%)</span>
        </div>
      `;
    }).join('');

    const wrongEl = document.getElementById('dash-wrong-list');
    if (wrongList.length === 0) {
      wrongEl.innerHTML = '<p class="muted">目前错题本为空，继续保持！</p>';
    } else {
      wrongEl.innerHTML = wrongList.map(q => `
        <div class="wrong-item">
          <div>
            <strong>${q.id} · ${(typeMap[q.type] || {}).name}</strong>
            ${renderLevelBadge(q.priority)}
            <div class="muted" style="margin-top:4px">${q.question.replace(/<[^>]+>/g, ' ').slice(0, 88)}…</div>
          </div>
          <div class="wrong-item-actions">
            <button class="ghost-btn" data-wrong-map="${q.id}">🗺️ 回看导图</button>
            <button class="ghost-btn" data-goto-q="${q.id}">去重做 →</button>
          </div>
        </div>
      `).join('');
    }
  }

  // ================= 事件绑定 =================
  function bindEvents() {
    document.querySelectorAll('.nav-tab').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    document.getElementById('btn-share').addEventListener('click', sharePage);

    document.getElementById('btn-return-quiz').addEventListener('click', () => {
      const ret = ui.returnToQuiz;
      ui.returnToQuiz = null;
      if (!ret) return;
      if (ret.fromExam && ui.exam) {
        switchView('exam');
      } else {
        switchView('quiz');
        const idx = ui.quizList.findIndex(q => q.id === ret.qid);
        if (idx >= 0) { ui.quizIndex = idx; renderQuizStage(); }
      }
    });

    // 脑图工具栏
    document.querySelectorAll('.mm-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.mmMode = btn.dataset.mode;
        document.querySelectorAll('.mm-mode-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderMindmap();
      });
    });

    document.querySelectorAll('.priority-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.mmLevel = btn.dataset.level;
        document.querySelectorAll('.priority-pill').forEach(b => b.classList.toggle('active', b === btn));
        renderMindmap();
      });
    });

    document.getElementById('mm-chapter-select').addEventListener('change', e => {
      ui.mmChapter = e.target.value;
      renderMindmap();
    });

    document.getElementById('mm-search').addEventListener('input', e => {
      ui.mmSearch = e.target.value;
      renderMindmap();
    });

    document.getElementById('btn-cloak-toggle').addEventListener('click', e => {
      ui.cloakMode = !ui.cloakMode;
      document.body.classList.toggle('cloak-mode', ui.cloakMode);
      e.currentTarget.classList.toggle('active', ui.cloakMode);
      e.currentTarget.textContent = ui.cloakMode ? '🙈 退出关键词挖空' : '👁️ 关键词挖空';
      document.querySelectorAll('.cloak-token.revealed').forEach(el => el.classList.remove('revealed'));
      showToast(ui.cloakMode ? '已开启关键词挖空：点击黑色胶囊逐个揭晓' : '已退出关键词挖空');
    });

    document.getElementById('btn-cover-toggle').addEventListener('click', e => {
      ui.coverMode = !ui.coverMode;
      ui.revealedCovers = {};
      e.currentTarget.classList.toggle('active-toggle', ui.coverMode);
      e.currentTarget.textContent = ui.coverMode ? '📖 全部展开答案' : '🙈 整条遮盖背诵';
      renderMindmap();
      showToast(ui.coverMode ? '已整条遮盖答案：可按小标题/引导问题逐条复述揭晓' : '已全部展开');
    });

    document.getElementById('btn-expand-all').addEventListener('click', () => {
      ui.collapsedChapters = {};
      ui.coverMode = false;
      ui.revealedCovers = {};
      document.getElementById('btn-cover-toggle').classList.remove('active-toggle');
      document.getElementById('btn-cover-toggle').textContent = '🙈 整条遮盖背诵';
      renderMindmap();
    });

    document.getElementById('btn-collapse-all').addEventListener('click', () => {
      mindmapData.forEach(ch => { ui.collapsedChapters[ch.id] = true; });
      if (ui.mmMode === 'focus') {
        ui.coverMode = true; ui.revealedCovers = {};
        document.getElementById('btn-cover-toggle').classList.add('active-toggle');
        document.getElementById('btn-cover-toggle').textContent = '📖 全部展开答案';
      }
      renderMindmap();
    });

    document.getElementById('btn-export-md').addEventListener('click', exportMindmapMarkdown);

    // 脑图容器点击与变更委托
    const mmContainer = document.getElementById('mindmap-container');
    mmContainer.addEventListener('click', e => {
      const pracUnit = e.target.closest('[data-practice-unit]');
      if (pracUnit) { e.stopPropagation(); practiceUnit(pracUnit.dataset.practiceUnit); return; }

      const pracChap = e.target.closest('[data-practice-chap]');
      if (pracChap) { e.stopPropagation(); practiceChapter(pracChap.dataset.practiceChap); return; }

      const selUnit = e.target.closest('[data-select-unit]');
      if (selUnit) {
        ui.focusUnitId = selUnit.dataset.selectUnit;
        ui.revealedCovers = {};
        renderMindmap();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      const togCov = e.target.closest('[data-toggle-cover]');
      if (togCov) {
        const k = togCov.dataset.toggleCover;
        if (ui.coverMode) {
          ui.revealedCovers[k] = !ui.revealedCovers[k];
        } else {
          ui.coverMode = true;
          // 除本条外都保持显示，只遮盖本条
          ui.revealedCovers = {};
          if (ui.mmMode === 'focus') {
            const cur = focusMapById[ui.focusUnitId];
            if (cur) cur.branches.forEach((_, i) => {
              const fk = `f-${cur.id}-${i}`;
              if (fk !== k) ui.revealedCovers[fk] = true;
            });
          } else {
            mindmapData.forEach(ch => ch.branches.forEach((br, bi) => br.items.forEach((_, ii) => {
              const nk = `${ch.id}-${bi}-${ii}`;
              if (nk !== k) ui.revealedCovers[nk] = true;
            })));
          }
          document.getElementById('btn-cover-toggle').classList.add('active-toggle');
          document.getElementById('btn-cover-toggle').textContent = '📖 全部展开答案';
        }
        renderMindmap();
        return;
      }

      const cloak = e.target.closest('.cloak-token');
      if (cloak && ui.cloakMode) {
        cloak.classList.toggle('revealed');
        return;
      }

      const memBtn = e.target.closest('[data-mem]');
      if (memBtn) {
        const k = memBtn.dataset.mem;
        if (state.memorized[k]) delete state.memorized[k];
        else state.memorized[k] = true;
        saveState();
        renderMindmap();
        return;
      }

      const tog = e.target.closest('[data-toggle-chap]');
      if (tog) {
        const cid = tog.dataset.toggleChap;
        ui.collapsedChapters[cid] = !ui.collapsedChapters[cid];
        renderMindmap();
      }
    });

    mmContainer.addEventListener('change', e => {
      if (e.target.id === 'mobile-unit-select') {
        ui.focusUnitId = e.target.value;
        ui.revealedCovers = {};
        renderMindmap();
      }
    });

    // 题型与筛选
    document.getElementById('quiz-type-grid').addEventListener('click', e => {
      const card = e.target.closest('[data-qtype]');
      if (!card) return;
      ui.quizType = card.dataset.qtype;
      renderQuizTypes();
      refreshQuizList(true);
      renderQuizStage();
    });

    document.querySelectorAll('.quiz-view-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.quizView = btn.dataset.qview;
        document.querySelectorAll('.quiz-view-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderQuizStage();
      });
    });

    document.getElementById('quiz-unit-filter').addEventListener('change', e => {
      ui.quizUnit = e.target.value; refreshQuizList(true); renderQuizStage();
    });
    document.getElementById('quiz-priority-filter').addEventListener('change', e => {
      ui.quizPriority = e.target.value; refreshQuizList(true); renderQuizStage();
    });
    document.getElementById('quiz-chapter-filter').addEventListener('change', e => {
      ui.quizChapter = e.target.value; refreshQuizList(true); renderQuizStage();
    });
    document.getElementById('quiz-status-filter').addEventListener('change', e => {
      ui.quizStatus = e.target.value; refreshQuizList(true); renderQuizStage();
    });
    document.getElementById('quiz-search').addEventListener('input', e => {
      ui.quizSearch = e.target.value; refreshQuizList(true); renderQuizStage();
    });
    document.getElementById('btn-reset-quiz-filter').addEventListener('click', () => {
      ui.quizType = 'all';
      ui.quizUnit = 'all';
      ui.quizPriority = 'all';
      ui.quizChapter = 'all';
      ui.quizStatus = 'all';
      ui.quizSearch = '';
      syncQuizFilterControls();
      renderQuizTypes();
      refreshQuizList(true);
      renderQuizStage();
      showToast('已重置全部筛选条件');
    });
    document.getElementById('btn-shuffle-quiz').addEventListener('click', () => {
      ui.quizList = shuffle(ui.quizList);
      ui.quizIndex = 0;
      renderQuizStage();
      showToast('已随机打乱当前题单顺序');
    });

    // 题库 & 考场统一交互
    function handleQuizInteraction(e) {
      const btn = e.target.closest('button');
      if (!btn) return;

      if (btn.id === 'btn-prev-q' && ui.quizIndex > 0) {
        ui.quizIndex--; renderQuizStage(); return;
      }
      if (btn.id === 'btn-next-q' && ui.quizIndex < ui.quizList.length - 1) {
        ui.quizIndex++; renderQuizStage(); return;
      }
      if (btn.dataset.jump !== undefined) {
        ui.quizIndex = Number(btn.dataset.jump); renderQuizStage(); return;
      }

      const act = btn.dataset.action;
      if (!act) return;
      const qid = btn.dataset.qid;
      const isExam = btn.dataset.exam === '1';
      const q = allQuestions.find(x => x.id === qid);
      if (!q) return;

      if (act === 'back-to-map') {
        jumpBackToMap(qid, isExam);
        return;
      }

      if (act === 'toggle-star') {
        if (state.starred[qid]) delete state.starred[qid];
        else state.starred[qid] = true;
        saveState();
        renderQuizStage();
        return;
      }

      if (act === 'pick-single' || act === 'pick-judge') {
        const val = act === 'pick-judge' ? (btn.dataset.val === 'true') : btn.dataset.val;
        if (isExam) {
          if (ui.exam.submitted) return;
          ui.exam.answers[qid] = { userAnswer: val };
          renderExamQuestions();
        } else {
          const prevStatus = state.results[qid] ? state.results[qid].status : null;
          const ok = q.type === 'judge' ? String(val) === String(judgeAnswer(q)) : String(val) === String(q.answer);
          state.results[qid] = { status: ok ? 'ok' : 'wrong', userAnswer: val };
          saveState();
          renderQuizTypes();
          renderQuizStage();
          if (ok && prevStatus === 'wrong') showToast('重做答对！已自动从错题本移出 ✅');
        }
        return;
      }

      if (act === 'toggle-multi') {
        const L=btn.dataset.val;
        if(isExam){ if(ui.exam.submitted) return; const cur=ui.exam.answers[qid]||{userAnswer:[]};
          const set=new Set(cur.userAnswer||[]); set.has(L)?set.delete(L):set.add(L);
          ui.exam.answers[qid]={userAnswer:[...set].sort()}; renderExamQuestions(); }
        else { const cur=state.results[qid]||{}; const set=new Set(Array.isArray(cur.userAnswer)?cur.userAnswer:[]);
          set.has(L)?set.delete(L):set.add(L); state.results[qid]={userAnswer:[...set].sort()}; saveState(); renderQuizStage(); }
        return;
      }
      if (act === 'check-multi') {
        const picked=(state.results[qid]&&state.results[qid].userAnswer)||[];
        const ok=[...picked].sort().join('')===q.answer;
        const prev=state.results[qid]?state.results[qid].status:null;
        state.results[qid]={status:ok?'ok':'wrong',userAnswer:picked}; saveState(); renderQuizTypes(); renderQuizStage();
        showToast(ok?'多选全对！':'未全对，已入错题本'); return;
      }
      if (act === 'check-blank') {
        const inputs = document.querySelectorAll(`input[data-blank-qid="${qid}"][data-exam="0"]`);
        const userArr = Array.from(inputs).map(el => el.value);
        const prevStatus = state.results[qid] ? state.results[qid].status : null;
        const ok = q.blanks.every((accept, i) =>
          accept.some(a => normalizeText(a) === normalizeText(userArr[i]))
        );
        state.results[qid] = { status: ok ? 'ok' : 'wrong', userAnswer: userArr };
        saveState();
        renderQuizTypes();
        renderQuizStage();
        if (ok && prevStatus === 'wrong') showToast('重做答对！已自动从错题本移出 ✅');
        else showToast(ok ? '全部填写正确！' : '部分空格未完全匹配，若为同义表达可点下方“改为已掌握”');
        return;
      }

      if (act === 'reveal-subj') {
        const ta = document.querySelector(`textarea[data-subj-qid="${qid}"][data-exam="0"]`);
        const cur = state.results[qid] || {};
        state.results[qid] = {
          ...cur,
          userAnswer: ta ? ta.value : (cur.userAnswer || ''),
          revealed: true
        };
        saveState();
        renderQuizStage();
        return;
      }

      if (act === 'rate-override') {
        const prevStatus = state.results[qid] ? state.results[qid].status : null;
        const cur = state.results[qid] || {};
        state.results[qid] = { ...cur, status: btn.dataset.rate, revealed: true };
        saveState();
        if (isExam) {
          renderExamQuestions();
        } else {
          renderQuizTypes();
          renderQuizStage();
        }
        if (btn.dataset.rate === 'ok') {
          showToast(prevStatus === 'wrong' ? '已改为已掌握，并自动从错题本移出 ✅' : '已标记为已掌握 ✅');
        } else {
          showToast('已标记为待巩固并加入错题本 📌');
        }
      }
    }

    document.getElementById('quiz-stage').addEventListener('click', handleQuizInteraction);
    document.getElementById('exam-questions-list').addEventListener('click', handleQuizInteraction);

    function handleInputSync(e) {
      const el = e.target;
      if (el.dataset.blankQid) {
        const qid = el.dataset.blankQid;
        const idx = Number(el.dataset.bidx);
        const isExam = el.dataset.exam === '1';
        if (isExam && ui.exam) {
          const q = allQuestions.find(x => x.id === qid);
          const cur = ui.exam.answers[qid] || { userAnswer: q.blanks.map(() => '') };
          cur.userAnswer[idx] = el.value;
          ui.exam.answers[qid] = cur;
        }
      } else if (el.dataset.subjQid) {
        const qid = el.dataset.subjQid;
        const isExam = el.dataset.exam === '1';
        if (isExam && ui.exam) {
          ui.exam.answers[qid] = { ...(ui.exam.answers[qid] || {}), userAnswer: el.value };
        }
      } else if (el.dataset.kpQid) {
        const qid = el.dataset.kpQid;
        const kidx = Number(el.dataset.kidx);
        const isExam = el.dataset.exam === '1';
        if (!isExam) {
          const cur = state.results[qid] || { revealed: true, kpChecked: [] };
          const set = new Set(cur.kpChecked || []);
          if (el.checked) set.add(kidx); else set.delete(kidx);
          cur.kpChecked = Array.from(set);
          state.results[qid] = cur;
          saveState();
        }
      }
    }

    document.getElementById('quiz-stage').addEventListener('change', handleInputSync);
    document.getElementById('quiz-stage').addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && e.target.dataset.blankQid && e.target.dataset.exam === '0') {
        const btn = document.querySelector(`button[data-action="check-blank"][data-qid="${e.target.dataset.blankQid}"]`);
        if (btn) btn.click();
      }
    });
    document.getElementById('exam-questions-list').addEventListener('input', handleInputSync);
    document.getElementById('exam-questions-list').addEventListener('change', handleInputSync);

    // 模拟考场按钮
    document.querySelectorAll('.start-exam-btn').forEach(b => {
      b.addEventListener('click', () => startExam(b.dataset.preset));
    });
    document.getElementById('btn-submit-exam').addEventListener('click', submitExam);
    document.getElementById('btn-quit-exam').addEventListener('click', () => {
      clearInterval(ui.examTimerId);
      ui.exam = null;
      document.getElementById('exam-active').classList.add('hidden');
      document.getElementById('exam-result').classList.add('hidden');
      document.getElementById('exam-setup').classList.remove('hidden');
    });
    document.getElementById('exam-result').addEventListener('click', e => {
      if (e.target.id === 'btn-back-exam-setup') {
        ui.exam = null;
        document.getElementById('exam-active').classList.add('hidden');
        document.getElementById('exam-result').classList.add('hidden');
        document.getElementById('exam-setup').classList.remove('hidden');
      }
    });

    // 看板与错题本
    document.getElementById('btn-practice-wrong').addEventListener('click', () => {
      ui.quizType = 'all';
      ui.quizUnit = 'all';
      ui.quizPriority = 'all';
      ui.quizChapter = 'all';
      ui.quizStatus = 'wrong';
      ui.quizSearch = '';
      ui.quizView = 'single';
      syncQuizFilterControls();
      refreshQuizList(true);
      switchView('quiz');
    });

    document.getElementById('dash-wrong-list').addEventListener('click', e => {
      const mapBtn = e.target.closest('[data-wrong-map]');
      if (mapBtn) {
        jumpBackToMap(mapBtn.dataset.wrongMap, false);
        return;
      }
      const b = e.target.closest('[data-goto-q]');
      if (!b) return;
      const targetId = b.dataset.gotoQ;
      ui.quizType = 'all';
      ui.quizUnit = 'all';
      ui.quizPriority = 'all';
      ui.quizChapter = 'all';
      ui.quizStatus = 'all';
      ui.quizSearch = '';
      ui.quizView = 'single';
      syncQuizFilterControls();
      refreshQuizList(true);
      const foundIdx = ui.quizList.findIndex(q => q.id === targetId);
      if (foundIdx >= 0) ui.quizIndex = foundIdx;
      switchView('quiz');
    });

    document.getElementById('btn-export-progress').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify({ ...state, _subject: SUBJECT.id, _subjectName: SUBJECT.name, _storageKey: STORAGE_KEY }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${SUBJECT.name}学习进度备份.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      showToast('学习进度已导出');
    });

    document.getElementById('input-import-progress').addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (parsed && typeof parsed === 'object') {
            if (parsed._subject && parsed._subject !== SUBJECT.id) {
              showToast(`这是${parsed._subjectName || parsed._subject}的备份，不能导入${SUBJECT.name}，记录未改动`);
              return;
            }
            if (!parsed._subject) {
              const qids = new Set(allQuestions.map(q => q.id));
              const resKeys = Object.keys(parsed.results || {});
              const starKeys = Object.keys(parsed.starred || {});
              if ((resKeys.length || starKeys.length) && !resKeys.some(k => qids.has(k)) && !starKeys.some(k => qids.has(k))) {
                showToast('备份里的题号不属于本科目，疑似其他课程备份，记录未改动');
                return;
              }
            }
            state = { dark: !!parsed.dark, memorized: parsed.memorized || {}, results: parsed.results || {}, starred: parsed.starred || {} };
            saveState();
            renderDashboard();
            showToast('学习进度导入成功！');
          }
        } catch (err) {
          showToast('文件格式不正确，导入失败');
        }
      };
      reader.readAsText(file);
    });

    document.getElementById('btn-reset-progress').addEventListener('click', () => {
      if (!confirm('确定要清空所有背诵打卡、答题记录与错题本吗？')) return;
      state = { dark: state.dark, memorized: {}, results: {}, starred: {} };
      saveState();
      renderDashboard();
      showToast('本地学习记录已清空');
    });
  }

  // 启动初始化
  initTheme();
  populateSelects();
  updateWrongBadge();
  bindEvents();
  renderMindmap();

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action="ai-explain"]');
    if (!btn) return;
    const qid = btn.dataset.qid;
    const box = document.getElementById('ai-explain-' + qid);
    if (!box) return;
    box.style.display = 'block';
    box.textContent = 'AI 正在讲解，稍等几秒…';
    btn.disabled = true;
    try {
      const r = await fetch('/api/explain', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({qid, subject: SUBJECT.id})});
      const d = await r.json();
      const expl = String(d.explain || '').trim();
      box.textContent = (expl && expl.length >= 60 && !/见上|见复习|见提纲|见手册/.test(expl)) ? expl : (d.error || 'AI 讲解未生成完整解析，请再点一次');
    } catch (err) {
      box.textContent = '网络出错，稍后再试';
    }
    btn.disabled = false;
  });

})();
