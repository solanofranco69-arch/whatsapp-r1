"""Generate the CREATION-INSTALL QR for WhatsApp R1.

This is the QR that puts the app onto your R1. It encodes the rabbit creation
JSON metadata (NOT a bare URL) — same format as r1-app. It is NOT the WhatsApp
pairing QR; that one is produced at runtime by the bridge and shown inside the
app's Pairing screen.

Run:  python make_qr.py
"""
import json
import qrcode

creation = {
    "title": "WhatsApp R1",
    "url": "https://solanofranco69-arch.github.io/whatsapp-r1/creation/",
    "description": "Link your WhatsApp via a self-hosted bridge: real chats, AI drafting, voice notes.",
    "iconUrl": "",
    "themeColor": "#FE5F00",
}

payload = json.dumps(creation)
qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=10, border=4)
qr.add_data(payload)
qr.make(fit=True)
qr.make_image(fill_color="black", back_color="white").save("qr.png")
print("Saved qr.png (creation-install QR)")
print(payload)
