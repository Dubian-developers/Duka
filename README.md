# Duka – sales tracker with M-Pesa STK push

## Run it
1. Install Node 18+ from nodejs.org
2. In this folder: `npm install`
3. Copy `.env.example` to `.env` and fill in your Daraja details
4. `npm start`, then open http://localhost:3000

## Getting the M-Pesa keys
- Create an app at https://developer.safaricom.co.ke (Lipa Na M-Pesa Sandbox) to get the consumer key, secret and passkey. Sandbox shortcode is 174379.
- Safaricom must reach your server to confirm payments. While testing, run `ngrok http 3000` and put the https address in PUBLIC_URL.
- Going live: apply for Go Live on the portal, set MPESA_ENV=production, and use your own Paybill or Till number (Till = CustomerBuyGoodsOnline).

Sales are saved in `sales.json`. Back it up regularly.
