// before the first paint; kept up to date by src/lib/theme.ts
;(function () {
  var t
  try {
    t = localStorage.getItem('liner.theme')
  } catch (e) {}
  if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  document.documentElement.dataset.theme = t
})()
