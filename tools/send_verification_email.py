#!/usr/bin/env python3
"""Send one OpenChat verification message over Gmail SMTP SSL.

Input is a single JSON object on stdin: {"to": "...", "code": "123456"}.
Credentials are read only from the process environment and never logged.
"""
import html
import json
import os
import smtplib
import sys
from email.message import EmailMessage
from email.utils import formataddr


def main() -> int:
    data = json.load(sys.stdin)
    recipient = data.get("to", "")
    code = data.get("code", "")
    sender_email = os.environ.get("OPENCHAT_GMAIL_ADDRESS", "fabriciocifuentes26@gmail.com")
    sender_name = os.environ.get("OPENCHAT_GMAIL_NAME", "Fabricio Cifuentes")
    password = os.environ.get("OPENCHAT_GMAIL_APP_PASSWORD", "").replace(" ", "")
    if not password or not recipient or len(code) != 6 or not code.isdigit():
        return 2

    subject = f"OpenChat Verification Code Is {code}"
    safe_code = html.escape(code)
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = formataddr((sender_name, sender_email))
    message["To"] = recipient
    message.set_content(
        f"Your OpenChat verification code is {code}.\n\n"
        "It expires in 10 minutes. If you did not request this code, you can ignore this email.\n"
        "For your security, do not share this code with anyone."
    )
    message.add_alternative(f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OpenChat verification</title></head>
<body style="margin:0;background:#0c1020;color:#edf0ff;font-family:Arial,Helvetica,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">Your OpenChat sign-in code is ready. It expires in 10 minutes.</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0c1020;padding:36px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background:#151a2b;border:1px solid #2a3150;border-radius:20px;overflow:hidden">
<tr><td style="padding:28px 32px 22px;border-bottom:1px solid #2a3150"><div style="font-size:13px;letter-spacing:2px;font-weight:bold;color:#9eabff">OPENCHAT</div><h1 style="margin:16px 0 0;font-size:25px;line-height:1.25;color:#fff">Verify your sign-in</h1></td></tr>
<tr><td style="padding:28px 32px 32px"><p style="margin:0 0 18px;color:#c8cde0;font-size:15px;line-height:1.65">Enter this one-time code in the OpenChat sign-in screen to continue:</p>
<div style="padding:20px 12px;text-align:center;border-radius:14px;background:#202744;border:1px solid #38436f;color:#fff;font-size:34px;letter-spacing:10px;font-weight:bold">{safe_code}</div>
<p style="margin:18px 0 0;color:#aeb6cf;font-size:14px;line-height:1.65">This code expires in <strong style="color:#edf0ff">10 minutes</strong>. For your security, never share it with anyone.</p>
<p style="margin:18px 0 0;color:#8992ac;font-size:13px;line-height:1.6">If you did not try to sign in to OpenChat, you can safely ignore this message. No changes will be made to your account.</p>
</td></tr></table><p style="margin:18px 0 0;color:#737c97;font-size:12px">This is an automated account security message.</p>
</td></tr></table></body></html>""", subtype="html")

    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=15) as smtp:
        smtp.login(sender_email, password)
        smtp.send_message(message)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception:
        # Do not print SMTP responses, addresses, message content, or secrets.
        raise SystemExit(1)
