# Đế Chế Mobile (Age of Empires RTS — iOS IPA)

Game chiến thuật thời gian thực (RTS) phong cách **Đế Chế (AOE)** thiết kế riêng cho màn hình cảm ứng iPhone/iPad, đóng gói sẵn cấu hình **XcodeGen + GitHub Actions** để tự động build file `.ipa` không cần chứng chỉ Apple Developer.

## Tính năng nổi bật
- **4 Thời Kỳ**: Thời Đồ Đá (Đời I) → Thời Công Cụ (Đời II) → Thời Đồ Đồng (Đời III) → Thời Đồ Sắt (Đời IV).
- **4 Nền Văn Minh**: Shang, Assyrian, Persian, Egyptian với chỉ số đặc trưng chuẩn Đế Chế.
- **Đầy đủ tài nguyên & công trình**: Thực, Gỗ, Vàng, Đá; Nhà Chính, Nhà Dân, Kho Tài Nguyên, Ruộng, Trại Lính, Nhà Cung, Nhà Ngựa, Tháp Canh, Xưởng Pháo.
- **Đa dạng quân chủng**: Nông Dân, Chùy, Kiếm Sĩ, Cung T, Cung R, Ngựa Dò, Ngựa Chém, Voi Thần (đánh lan), Pháo Đá / Pháo Hạng Nặng.
- **Tối ưu cảm ứng iPhone**: Chạm chọn/ra lệnh, kéo bản đồ, nút khoanh quân hàng loạt, chụm 2 ngón phóng to/thu nhỏ, nút tìm Dân Rảnh, chọn Toàn Quân, Minimap tương tác, rung Taptic Engine.
- **Sương mù chiến tranh (Fog of War)** & **AI đối thủ 3 cấp độ** (Dễ / Trung Bình / Khó).

## Cách xuất file `.ipa` bằng GitHub Actions
1. Giải nén dự án này và đẩy toàn bộ lên repository GitHub của bạn (nhánh `main`):
   ```bash
   git init
   git add .
   git commit -m "Khoi tao game De Che Mobile"
   git branch -M main
   git remote add origin https://github.com/<tai-khoan>/<ten-repo>.git
   git push -u origin main --force
   ```
2. Vào tab **Actions** trên GitHub → chọn workflow **Build Đế Chế Mobile IPA** (tự chạy khi push, hoặc bấm **Run workflow** để chạy thủ công).
3. Chờ khoảng 1–2 phút build xong → cuộn xuống mục **Artifacts** → tải về **DeCheMobile-IPA** (bên trong có file `DeCheMobile.ipa`).
4. Cài lên iPhone bằng **TrollStore**, **AltStore**, **Sideloadly**, hoặc **ESign / Scarlet**.
