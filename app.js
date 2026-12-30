(() => {
  'use strict';
  if (!window.HTMLDialogElement) return;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const clone = id => $('#' + id).content.cloneNode(true);
  const cards = $('.cards');
  const dialog = $('dialog');
  const actions = $('.dialog-actions');
  const content = $('.dialog-content');
  const search = $('#query');
  const topics = $$('.topics button');
  const homeTitle = document.title;
  const store = {
    read(key, fallback) {
      try { return JSON.parse(localStorage.getItem('safe-life:' + key)) ?? fallback; }
      catch { return fallback; }
    },
    write(key, value) {
      try {
        localStorage.setItem('safe-life:' + key, JSON.stringify(value));
        return true;
      } catch { return false; }
    }
  };
  const bookmarks = store.read('saved', []);
  let saved = new Set(Array.isArray(bookmarks) ? bookmarks : []);
  let topic = 'all';
  let savedOnly = false;
  let activeGuide;
  let noticeTimer;

  function notify(message) {
    clearTimeout(noticeTimer);
    const target = $(dialog.open ? '.feedback' : '.toast');
    target.textContent = message;
    noticeTimer = setTimeout(() => { target.textContent = ''; }, 2300);
  }

  const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
  const guides = $$('article', cards).map(article => {
    const link = $('h2 a', article);
    const button = $('.bookmark', clone('bookmark'));
    const id = link.hash.slice(1);
    const title = link.textContent;
    const index = normalize([title, article.dataset.tags, $('.intro p', article).textContent,
      $('.tag', article).textContent,
      $(article.classList.contains('brief') ? '.case-story' : '.detail', article).textContent].join(' '));
    const preview = document.createElement('p');
    preview.className = 'case-preview';
    const label = document.createElement('strong');
    label.textContent = '案例';
    preview.append(label, $('.case-story', article).textContent);
    $('.intro p', article).after(preview);
    article.append(button);
    button.addEventListener('click', () => toggleSaved(id));
    return { article, id, title, index, button };
  });

  // 先匹配整词。没有命中时，再从问句里提取关键词。
  const segmenter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' }) : null;
  function keywords(query) {
    return query.trim().split(/\s+/).map(normalize).filter(Boolean).map(term => {
      const exact = index => index.includes(term);
      if (!segmenter || term.length < 4 || guides.some(guide => exact(guide.index))) return exact;
      const parts = [...segmenter.segment(term)].map(p => p.segment).filter(word =>
        (word.length > 1 || '刀冰火'.includes(word)) &&
        !/^(里面|怎么|怎么办|能不能|如何|是否|什么|需要|可以|为什么|应该|处理|清理|时候|不能|可不可以)$/.test(word)
      );
      return parts.length ? index => parts.every(p => index.includes(p)) : exact;
    });
  }

  function paintBookmarks() {
    for (const { id, title, button } of guides) {
      const isSaved = saved.has(id);
      button.setAttribute('aria-pressed', isSaved);
      button.setAttribute('aria-label', (isSaved ? '取消收藏' : '收藏') + '「' + title + '」');
      button.title = isSaved ? '取消收藏' : '加入收藏';
    }
    const saveButton = $('.save', actions);
    if (saveButton && activeGuide) {
      const isSaved = saved.has(activeGuide.id);
      saveButton.setAttribute('aria-pressed', isSaved);
      $('span', saveButton).textContent = isSaved ? '已收藏' : '收藏';
    }
  }

  function toggleSaved(id) {
    if (saved.has(id)) saved.delete(id);
    else saved.add(id);
    const persisted = store.write('saved', [...saved]);
    const message = saved.has(id) ? '已加入我的收藏' : '已取消收藏';
    notify(persisted ? message : message + '，仅本页有效');
    paintBookmarks();
    if (savedOnly) render(true);
  }

  // 先搜索整份手册，再显示当前页。收藏变动时保留仍然有效的页码。
  const pageSize = 24;
  let pageNumber = 1;
  const pagers = $$('.pager');
  for (const pager of pagers) {
    $('.prev', pager).addEventListener('click', () => goToPage(pageNumber - 1));
    $('.next', pager).addEventListener('click', () => goToPage(pageNumber + 1));
    $('select', pager).addEventListener('change', event => goToPage(Number(event.target.value)));
  }
  function goToPage(number) {
    pageNumber = number;
    render(true);
    $('#guides').focus({ preventScroll: true });
    $('#guides').scrollIntoView({ block: 'start' });
  }
  function updatePagers(total) {
    const pages = Math.ceil(total / pageSize);
    pageNumber = Math.max(1, Math.min(pageNumber, pages));
    for (const pager of pagers) {
      pager.hidden = pages < 2;
      if (pager.hidden) continue;
      const select = $('select', pager);
      if (select.length !== pages) {
        select.replaceChildren(...Array.from({ length: pages }, (_, i) =>
          new Option('第 ' + (i + 1) + ' / ' + pages + ' 页', String(i + 1))));
      }
      select.value = String(pageNumber);
      $('.prev', pager).disabled = pageNumber === 1;
      $('.next', pager).disabled = pageNumber === pages;
    }
  }

  function render(keepPage = false) {
    if (keepPage !== true) pageNumber = 1;
    const terms = keywords(search.value);
    const filtering = terms.length > 0 || topic !== 'all';
    const matches = guides.filter(({article, id, index}) =>
      (!savedOnly || saved.has(id)) &&
      (topic === 'all' || article.classList.contains(topic)) &&
      terms.every(match => match(index)));
    const count = matches.length;
    updatePagers(count);
    const start = (pageNumber - 1) * pageSize;
    const visible = new Set(matches.slice(start, start + pageSize));
    for (const guide of guides) {
      const hidden = !visible.has(guide);
      if (guide.article.hidden !== hidden) guide.article.hidden = hidden;
    }

    topics.forEach(button => button.setAttribute('aria-pressed', button.dataset.topic === topic));
    $('.clear').hidden = !search.value;
    $('.results').hidden = !savedOnly && !filtering;
    $('.results span').textContent = (savedOnly ? '我的收藏 · ' : '') +
      (terms.length ? '搜索「' + search.value.trim() + '」 · ' : '') + '共 ' + count + ' 条指南' +
      (count > pageSize ? '，当前第 ' + (start + 1) + '–' + (start + visible.size) + ' 条' : '');
    $('#reset').hidden = !filtering;
    const empty = $('.empty');
    empty.hidden = count !== 0;
    if (!count) {
      const noSaved = savedOnly && !filtering;
      $('h2', empty).textContent = noSaved ? '还没有收藏指南' : '没有找到匹配的指南';
      $('p', empty).textContent = noSaved
        ? '点击指南右上角的书签，就可以把它保存在这里。'
        : '试试其他关键词，或清除当前筛选。';
      $('use', empty).setAttribute('href', noSaved ? '#i-save' : '#i-search');
    }
  }

  function clearFilters() {
    search.value = '';
    topic = 'all';
    render();
  }
  function showResults() {
    render();
    search.blur();
    if ($('#guides').getBoundingClientRect().top > innerHeight * .42) {
      $('#guides').scrollIntoView({block: 'start'});
    }
  }
  $('.search').addEventListener('submit', event => {
    event.preventDefault();
    showResults();
  });
  search.addEventListener('input', render);
  $('.clear').addEventListener('click', () => {
    search.value = '';
    search.focus();
    render();
  });
  $('#reset').addEventListener('click', clearFilters);
  $$('.popular button').forEach(button => {
    button.addEventListener('click', () => {
      topic = 'all';
      search.value = button.textContent;
      showResults();
    });
  });
  topics.forEach(button => {
    button.addEventListener('click', () => {
      topic = button.dataset.topic;
      render();
    });
  });
  document.addEventListener('keydown', event => {
    if (event.key === '/' && !event.ctrlKey && !event.altKey && !event.metaKey &&
        !dialog.open && event.target !== search) {
      event.preventDefault();
      search.focus();
      search.select();
    }
  });

  // 长列表返回顶部时保留搜索、分类和收藏筛选。
  const toTop = $('.to-top');
  function showTopButton() {
    toTop.hidden = window.scrollY < window.innerHeight;
  }
  window.addEventListener('scroll', showTopButton, { passive: true });
  window.addEventListener('resize', showTopButton);
  toTop.addEventListener('click', () => {
    window.scrollTo(0, 0);
    $('.brand').focus({ preventScroll: true });
  });
  showTopButton();

  function changeView(view) {
    cards.classList.toggle('list', view === 'list');
    $$('.views button').forEach(button => button.setAttribute('aria-pressed', button.dataset.view === view));
  }
  $$('.views button').forEach(button => {
    button.addEventListener('click', () => {
      changeView(button.dataset.view);
      store.write('view', button.dataset.view);
    });
  });
  window.addEventListener('storage', event => {
    if (event.key !== 'safe-life:saved' && event.key !== null) return;
    const data = store.read('saved', []);
    saved = new Set(Array.isArray(data) ? data : []);
    paintBookmarks();
    render(true);
  });

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href);
      notify('已复制指南链接');
    } catch {
      window.prompt('复制这条指南的链接', location.href);
    }
  }

  function showDialog(page, guide) {
    activeGuide = guide;
    actions.replaceChildren();
    content.replaceChildren();
    dialog.className = guide ? guide.article.className : page;
    if (guide) {
      const heading = document.createElement('h2');
      heading.id = 'modal-heading';
      heading.textContent = guide.title;
      content.append(heading, $('.detail', guide.article).cloneNode(true));
      actions.append($('.tag', guide.article).cloneNode(true), clone('tools'));
      $('.save', actions).addEventListener('click', () => toggleSaved(guide.id));
      $('.copy', actions).addEventListener('click', copyLink);
      paintBookmarks();
    } else {
      content.append(clone(page));
    }
    document.title = $('#modal-heading', dialog).textContent + ' · 平安日常';
    $('.feedback').textContent = $('.toast').textContent = '';
    if (!dialog.open) dialog.showModal();
    else $('.close').focus();
    dialog.scrollTop = 0;
  }

  // 哈希地址支持项目子路径和直接打开 index.html。关闭详情时保留搜索与滚动位置。
  function route(reset = false) {
    const page = location.hash.slice(1);
    const guide = guides.find(item => item.id === page);
    if (guide || page === 'about' || page === 'help' || page === 'sites') {
      showDialog(page, guide);
      return;
    }
    const wasOpen = dialog.open;
    if (wasOpen) dialog.close();
    const nextSaved = page === 'saved';
    if (reset || savedOnly !== nextSaved) {
      savedOnly = nextSaved;
      clearFilters();
      window.scrollTo(0, 0);
    }
    document.title = savedOnly ? '我的收藏 · 平安日常' : homeTitle;
    const current = savedOnly ? '#saved-link' : '#home';
    $$('#home, #saved-link').forEach(link => link.removeAttribute('aria-current'));
    $(current).setAttribute('aria-current', 'page');
    search.placeholder = savedOnly ? '在我的收藏中搜索…' : '搜索安全问题，如冰箱除冰…';
    if (wasOpen && activeGuide?.article.hidden) $('#guides').focus({ preventScroll: true });
    activeGuide = null;
  }

  function navigate(hash) {
    const next = new URL(location.href);
    next.hash = hash;
    if (next.href !== location.href) {
      history.pushState({ entered: true }, '', next);
    }
    route(hash === '#top' || hash === '#saved');
  }
  function closeDialog() {
    if (history.state?.entered) history.back();
    else {
      const next = new URL(location.href);
      next.hash = '';
      history.replaceState(null, '', next);
      route();
    }
  }
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (!link || link.classList.contains('skip') || event.metaKey || event.ctrlKey ||
        event.altKey || event.shiftKey || event.defaultPrevented) return;
    event.preventDefault();
    if (link.id === 'back-top') window.scrollTo(0, 0);
    else navigate(link.hash);
  });
  $('.empty button').addEventListener('click', () => navigate('#top'));
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    closeDialog();
  });
  $('.close').addEventListener('click', closeDialog);
  dialog.addEventListener('click', event => {
    if (event.target === dialog) closeDialog();
  });
  window.addEventListener('popstate', () => route());

  changeView(store.read('view') === 'list' ? 'list' : 'grid');
  paintBookmarks();
  render();
  document.body.classList.add('ready');
  route();
})();
