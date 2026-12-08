# Scholar Lite

Ứng dụng học tập dạng static HTML/CSS/JavaScript, sử dụng Firebase Authentication, Cloud Firestore và Gemini API thông qua Vercel Serverless Function.

## Cấu hình

1. Điền cấu hình Firebase Web App trong `js/firebaseConfig.js`.
2. Trong Firebase Authentication, bật Email/Password và Google (nếu muốn đăng nhập Google).
3. Thêm domain triển khai và `localhost` vào Authorized domains.
4. Tạo Cloud Firestore Database.
5. Đặt biến môi trường `GEMINI_API_KEY` trong Vercel Project Settings → Environment Variables. Không đưa Gemini API key vào mã frontend.
6. Triển khai lên Vercel để sử dụng endpoint `/api/gemini`.

## Đồng bộ dữ liệu Firebase

Khi đăng nhập, Scholar Lite tải dữ liệu theo UID và ghi vào:

`users/{uid}/scholarLite/data`

Các trường được đồng bộ trong tài liệu chính:

- `tasks`: công việc To-do.
- `notes` và `note`: danh sách ghi chú và dữ liệu tương thích phiên bản cũ.
- `timetable`: thời gian biểu tuần.
- `pomodoroDurations`: thời lượng tập trung, nghỉ ngắn và nghỉ dài.
- `theme`: giao diện sáng/tối.
- `quizHistory`: tối đa 10 bộ câu hỏi gần nhất.
- `updatedAt`: thời điểm cập nhật gần nhất.

Lịch sử Trợ lý học tập nằm trong subcollection:

`users/{uid}/scholarLite/data/chats/{chatId}`

Mỗi cuộc trò chuyện lưu tiêu đề, tối đa 60 tin nhắn gần nhất và thời điểm cập nhật.

### Firestore Security Rules

Dùng quy tắc giới hạn người dùng chỉ đọc/ghi dữ liệu của chính UID của họ:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/scholarLite/{document=**} {
      allow read, write: if request.auth != null
                         && request.auth.uid == uid;
    }
  }
}
```

Không triển khai quy tắc cho phép mọi người đọc/ghi dữ liệu.

## Cách đồng bộ hoạt động

- Khi đăng nhập: tải dữ liệu từ Firestore vào ứng dụng.
- Khi thay đổi To-do, Note, Thời gian biểu, thiết lập Pomodoro, giao diện hoặc tạo quiz: lưu thay đổi lên Firestore.
- Khi mở lại ứng dụng hoặc đăng nhập trên thiết bị khác: tải dữ liệu theo tài khoản.
- Lịch sử chat được lưu riêng theo từng cuộc trò chuyện.
- Khi chưa đăng nhập: một số chức năng chỉ hoạt động trong phiên trình duyệt hiện tại; lịch Pomodoro và giao diện vẫn có bản lưu cục bộ.

## Gemini

Study Assistant và Quiz Generator gửi yêu cầu tới `/api/gemini`. Vercel Function sử dụng biến môi trường `GEMINI_API_KEY` để gọi Gemini Interactions API.

## Kiểm tra sau triển khai

1. Đăng nhập bằng tài khoản thử nghiệm.
2. Tạo To-do, Note, hoạt động thời gian biểu và quiz.
3. Đổi giao diện và thời lượng Pomodoro.
4. Tải lại trang hoặc đăng nhập cùng tài khoản trên trình duyệt khác.
5. Kiểm tra dữ liệu trong Firestore và xác nhận các mục trên được tải lại.
6. Đăng xuất và đăng nhập tài khoản khác để xác nhận dữ liệu giữa các UID không bị trộn.

Lưu ý: cập nhật mã nguồn không tự kiểm chứng quyền truy cập hoặc dữ liệu trong Firebase Console. Cần chạy các bước kiểm tra trên dự án Firebase thực tế.


## Firebase data synchronization

When a user is signed in, Scholar Lite stores app data under `users/{uid}/scholarLite/data`. Each account reads and writes only its own document:

- **To-do:** task list, completion status, category, priority, and due dates.
- **Notes:** all notes, their content, and update timestamps.
- **Timetable:** weekly activities; existing browser-only timetable data is migrated if it is not owned by another account.
- **Quiz Generator:** up to 30 generated quiz sets, saved answers, submission status, and scores. Selecting a saved quiz restores its previous attempt.
- **Pomodoro:** focus, short-break, and long-break durations. The live countdown itself is temporary and is not restored after a reload.
- **Appearance:** light/dark theme preference.
- **Study Assistant:** conversations are stored in `users/{uid}/scholarLite/data/chats`.

The Account page reads profile information from Firebase Authentication. Profile edits are saved with Firebase Auth's `updateProfile` operation.

Guests can continue using the app, but their data is not synchronized across devices. Sign in with the same Firebase account on another device to load that account's saved data. The Firebase configuration in `js/firebaseConfig.js` must point to the intended project, and Firestore rules must enforce per-user UID access as shown above.
