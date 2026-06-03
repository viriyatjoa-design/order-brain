# Order Brain

A tiny local-first PWA to capture WhatsApp orders for a racket-strings shop.
Paste a WhatsApp message → it extracts recipient + phone + address → add the
item from catalog autocomplete → track pack/ship status with an overdue flag.

**All order data stays in your browser (localStorage). Nothing is uploaded.**
Open `index.html`, or add the hosted page to your phone's home screen.

Files: `index.html` (UI) · `parse.js` (parser + catalog).
