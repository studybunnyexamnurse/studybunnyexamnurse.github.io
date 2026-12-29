# แนวข้อสอบพยาบาล 8 วิชา

เว็บฝึกทำแนวข้อสอบพยาบาล 8 วิชา วิชาละ 500 ข้อ รวม 4,000 ข้อ ทุกข้อมีเฉลย เหตุผลรายตัวเลือก และเอกสารอ้างอิง ต้องเข้าสู่ระบบด้วยบัญชี Google ที่อาจารย์อนุมัติแล้ว

ข้อสอบเขียนขึ้นใหม่ตามขอบเขตเนื้อหาของสภาการพยาบาล ไม่ใช่ข้อสอบจริง

## ข้อสอบอยู่ที่ไหน

**ห้ามนำไฟล์ข้อสอบขึ้น repository นี้** ที่นี่มีแค่หน้าเว็บ ข้อสอบเก็บใน Firestore และกฎใน `firestore.rules` ส่งข้อสอบให้เฉพาะอีเมลที่อนุมัติ

## ติดตั้ง

1. สร้างโปรเจกต์ที่ [Firebase console](https://console.firebase.google.com)
2. **Authentication** เปิดวิธีเข้าสู่ระบบ **Google** และเพิ่มโดเมนของเว็บใน **Settings > Authorized domains**
3. **Firestore Database** สร้างฐานข้อมูลแบบ Production แล้ววางเนื้อหาของ `firestore.rules` ในแท็บ **Rules** กด **Publish**
4. ในแท็บ **Data** สร้าง collection ชื่อ `owner` และ document ที่มี ID เป็นอีเมล Google ของอาจารย์ (ตัวพิมพ์เล็กทั้งหมด)
5. **Project settings > Your apps** เพิ่ม Web app แล้วนำค่า `firebaseConfig` มาใส่ใน `js/config.js`
6. เปิดเว็บ เข้าสู่ระบบด้วยอีเมลอาจารย์ กด **นักศึกษา** แล้วนำเข้าไฟล์ข้อสอบ

## แก้โค้ดส่วน Firebase

`js/firebase.js` สร้างจาก `src/backend.js`

```sh
npm install --no-save firebase esbuild
npx esbuild src/backend.js --bundle --minify --format=esm --external:./config.js --outfile=js/firebase.js
```

ฟอนต์ Bai Jamjuree และ IBM Plex Sans Thai Looped ใช้สัญญาอนุญาต SIL Open Font License
