// Shift + right click preserves the selection and asks Chrome to show its own menu.
// Leave unmodified Figma right-click behavior and editable controls untouched.
function nativeMenu(event) {
  try { if (!chrome.runtime?.id) return } catch { return }
  if (!event.shiftKey || event.target.closest?.('input,textarea,[contenteditable="true"]')) return
  if (event.type === 'contextmenu' || event.button === 2) event.stopImmediatePropagation()
}
for (const name of ['pointerdown','mousedown','contextmenu']) window.addEventListener(name,nativeMenu,true)
