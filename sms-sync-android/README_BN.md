# FF TOUR SMS Sync (Android Companion App)

এটি আপনার নিজের পেমেন্ট রিসিভিং ফোনের জন্য তৈরি একটি আলাদা **Admin-only SMS Sync** অ্যাপ।  
এটি চালু থাকলে কোনো **Cloudflare Worker**, **SMS Forwarder অ্যাপ**, **Webhook Secret** বা **Service Account JSON** লাগবে না — SMS আসা মাত্রই সরাসরি আপনার **FF TOUR Firebase Firestore (`gatewayReceipts`)**-এ সেভ হবে এবং প্লেয়ারের ডিপোজিট সাথে সাথে অটো-ভেরিফাই হয়ে যাবে।

## ১. একবারই যা চালু করবেন (Firebase Console)
1. **Firebase Console** → আপনার প্রজেক্ট (`pera-bot-e70bd`) → **Authentication** → **Sign-in method**
2. **Email/Password** চালু (Enable) করে **Save** করুন।

## ২. অ্যাপে লগইন করার জন্য Username ও Password তৈরি করুন
1. আপনার মূল **FF TOUR Admin Panel** → **Payment Gateway** ট্যাবে যান।
2. একদম নিচে **"FF TOUR SMS Sync App Accounts"** সেকশনে গিয়ে:
   - **Phone / Label Name:** যেমন `Main Payment Phone`
   - **App Username:** যেমন `7xsaiful`
   - **Password:** কমপক্ষে ৬ অক্ষরের আপনার পছন্দের একটি শক্তিশালী পাসওয়ার্ড দিন (অ্যাপের কোডের ভেতর কোনো পাসওয়ার্ড হার্ডকোড করা নেই — সম্পূর্ণ নিরাপদ Firebase Auth দিয়ে লগইন হয়)।
3. **Create Sync Login** চাপুন।

## ৩. APK বিল্ড করার নিয়ম
### Android Studio দিয়ে (সবচেয়ে সহজ)
1. `sms-sync-android` ফোল্ডারটি **Android Studio**-তে ওপেন করুন।
2. Gradle sync শেষ হলে **Build → Build Bundle(s) / APK(s) → Build APK(s)** চাপুন।
3. `app/build/outputs/apk/debug/app-debug.apk` ফাইলটি শুধু আপনার পেমেন্ট রিসিভিং ফোনে ইনস্টল করুন।

*(কোনো `google-services.json` ফাইল আলাদা করে বসাতে হবে না — অ্যাপটি সরাসরি `pera-bot-e70bd` ও ডাটাবেজ `ai-studio-950cd8ba-1f63-4288-ac53-3faff723ca8c`-এ কানেক্ট হয়।)*

## ৪. ফোনে ইনস্টল করার পর ৩টি পারমিশন অন করুন
অ্যাপে লগইন করে Dashboard-এর **Device Permissions** সেকশন থেকে:
1. **SMS Read & Receive** — Allow দিন।
2. **Notification Listener (Backup)** — ON করে দিন।
3. **Unrestricted Battery** — Allow দিন (Redmi/Xiaomi/Realme/Vivo ফোনে **Autostart ON** করে দিন)।

সব ঠিক থাকলে উপরে সবুজ **AUTO-SYNC ACTIVE** দেখাবে। চাইলে **Test SMS** বাটনে একটি bKash/Nagad/Rocket মেসেজ পেস্ট করে সাথে সাথেই টেস্ট করতে পারবেন।

## নিরাপত্তা নোট
- এই অ্যাকাউন্টটি শুধুমাত্র `gatewayReceipts` তৈরি করতে ও নিজের সিঙ্ক স্ট্যাটাস আপডেট করতে পারবে — কোনো ওয়ালেট, টুর্নামেন্ট বা অ্যাডমিন অ্যাক্সেস নেই।
- ফোন হারিয়ে গেলে FF TOUR Admin Panel → Payment Gateway → **Disable / Delete** চাপলেই এই অ্যাপের অ্যাক্সেস সাথে সাথে বন্ধ হয়ে যাবে।
- প্লেয়ারদের মূল অ্যাপে কখনোই এই SMS পারমিশন দেওয়া হয়নি।
