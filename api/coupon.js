// api/coupon.js
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { mobile, couponCode } = req.body;

  if (!mobile || !couponCode) {
    return res.status(400).json({ error: 'মোবাইল নম্বর এবং কুপন কোড দুটোই দিতে হবে।' });
  }

  try {
    // ডাটাবেজ ১ (ইউজার ডেটা)
    const dbUrl = process.env.FIREBASE_DB_URL.replace(/\/$/, '');
    const dbSecret = process.env.FIREBASE_DB_SECRET;

    // ডাটাবেজ ২ (কুপন কোড ডেটা)
    const dbUrl2 = process.env.FIREBASE_DB_URL2 ? process.env.FIREBASE_DB_URL2.replace(/\/$/, '') : null;
    const dbSecret2 = process.env.FIREBASE_DB_SECRET2;

    if (!dbUrl2 || !dbSecret2) {
      return res.status(500).json({ error: 'কুপন ডাটাবেজ কনফিগারেশন পাওয়া যায়নি।' });
    }

    // ১. কুপন কোডটি ডাটাবেজ ২-এ খোঁজা
    const couponRes = await fetch(`${dbUrl2}/Coupon-Codes/${couponCode}.json?auth=${dbSecret2}`);
    const couponData = await couponRes.json();

    if (!couponData) {
      return res.status(400).json({ error: 'কুপন কোডটি সঠিক নয় বা মেয়াদোত্তীর্ণ।' });
    }

    const couponAmount = Number(couponData.taka || 0);
    if (couponAmount <= 0) {
      return res.status(400).json({ error: 'কুপনে কোনো টাকার পরিমাণ নেই।' });
    }

    // ২. ইউজারের ডেটা আনা
    const userRes = await fetch(`${dbUrl}/user/${mobile}.json?auth=${dbSecret}`);
    const userData = await userRes.json();

    if (!userData) {
      return res.status(404).json({ error: 'ইউজার পাওয়া যায়নি।' });
    }

    // ৩. চেক করা ইউজার আগে এই কুপনটি ব্যবহার করেছে কিনা
    const usedCoupons = userData['used-coupons'] || {};
    if (usedCoupons[couponCode]) {
      return res.status(400).json({ error: 'আপনি ইতিমধ্যে এই কুপন কোডটি ব্যবহার করেছেন।' });
    }

    // ৪. নতুন ব্যালেন্স ও হিস্টোরি তৈরি
    const currentBalance = Number(userData['acount-balance'] || 0);
    const newBalance = currentBalance + couponAmount;
    const timeNow = new Date().toISOString();
    const trxId = 'COUPON_' + Date.now();

    // ৫. ডাটাবেজ ১-এ ইউজারের ব্যালেন্স ও হিস্টোরি আপডেট
    const updates = {
      'acount-balance': newBalance,
      [`used-coupons/${couponCode}`]: true, // কুপন ব্যবহারের রেকর্ড
      [`amount-history/${trxId}`]: {
        amount: couponAmount,
        info: `Coupon Code Redeemed (${couponCode})`,
        type: 'bonus',
        time: timeNow,
        trx_id: trxId
      }
    };

    const updateRes = await fetch(`${dbUrl}/user/${mobile}.json?auth=${dbSecret}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });

    if (!updateRes.ok) throw new Error('Failed to update database');

    // ৬. ডাটাবেজ ২-এ কুপনটি "Used" হিসেবে মার্ক করা
    await fetch(`${dbUrl2}/Coupon-Codes/${couponCode}.json?auth=${dbSecret2}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        status: 'used', 
        used_by: mobile, 
        used_at: timeNow 
      })
    });

    return res.status(200).json({
      success: true,
      message: `সফলভাবে ৳ ${couponAmount} কুপন রিডিম করা হয়েছে!`,
      newBalance: newBalance,
      amount: couponAmount
    });

  } catch (error) {
    console.error('Coupon API Error:', error);
    return res.status(500).json({ error: 'সার্ভার সমস্যা, পরে আবার চেষ্টা করুন।' });
  }
}
