export const cohortOptionsForYear = (yearValue: string | number) => {
  const year = Number(String(yearValue || '').match(/\d{4}/)?.[0] || 2026);
  const first = Math.max(1, year - 1960);
  return Array.from({ length: 5 }, (_, idx) => {
    const cohortNumber = first + idx;
    return {
      key: `K${cohortNumber}`,
      prefix: `${cohortNumber - 45}02`,
    };
  });
};

export const defaultAllowedCohortsForYear = (yearValue: string | number) =>
  cohortOptionsForYear(yearValue).slice(0, 3).map(item => item.key).join(',');

export const DEFAULT_REGISTRATION_RULES = [
  'Chỉ dành cho sinh viên nhận được thông báo.',
  'Mỗi sinh viên chọn tối đa 05 nơi thực tập.',
  'Sinh viên có thể lựa chọn các công ty không có trong Danh sách (các công ty đăng ký tiếp nhận thực tập sinh chính thức với Khoa). Nếu công ty đó có trong danh sách các công ty đã được Khoa thẩm định chất lượng thì sẽ được phê duyệt tự động. Ngược lại, công ty đó sẽ được Khoa xem xét và phê duyệt sau.',
  'Sinh viên có nhu cầu Thực tập tại trường có thể đăng ký Nơi thực tập là Trường Đại học Công nghệ, lưu ý phải tìm và được sự đồng ý hướng dẫn của Giảng viên Khoa CNTT.',
  'Sinh viên có thể thay đổi đăng ký bằng cách chọn "Huỷ tất cả đăng ký" và đăng ký lại từ đầu trong thời gian Khoa mở đăng ký.',
].join('\n');

export const DEFAULT_PLAN = `## KẾ HOẠCH TRIỂN KHAI HỌC PHẦN THỰC TẬP

Khoa Công nghệ Thông tin thông báo triển khai các học phần Thực tập dành cho sinh viên từ khóa **K68 trở về trước**, bao gồm các học phần:

1. **Thực tập Doanh nghiệp** (INT4002)
2. **Thực tập Chuyên ngành** (INT3508)
3. **Thực tập Doanh nghiệp Nhật Bản** (INT4003)

---

### 🔹 Thời hạn đăng ký
- **Thời gian:** Từ **18/05** đến **8h00, ngày 25/05/2026**
- 👉 **_Lưu ý quan trọng:_** Danh sách sinh viên đăng ký trên hệ thống sẽ được sử dụng làm danh sách chính thức để Khoa/Nhà trường thực hiện đăng ký học phần trên cổng đào tạo. Vì vậy, đề nghị sinh viên cân nhắc kỹ trước khi đăng ký và điền đầy đủ, chính xác thông tin theo yêu cầu.

---

### 📌 Mốc thời gian quan trọng

| STT | Mốc thời gian | Nội dung công việc |
| :---: | :--- | :--- |
| **1** | **25/05 – 31/05** | Khoa gửi danh sách sinh viên đăng ký đến các doanh nghiệp để tiến hành phỏng vấn (nếu có). |
| **2** | **25/05 – 31/05** | Khoa phân công giảng viên hướng dẫn thực tập cho sinh viên. |
| **3** | **10/06 – 17/06/2026** | Sinh viên chủ động liên hệ với Thầy/Cô hướng dẫn để trao đổi, nhận hướng dẫn về nội dung thực tập, kế hoạch thực hiện và các yêu cầu liên quan đến học phần. |
| **4** | **15/06 – 31/08** | **Sinh viên bắt đầu kỳ thực tập tại doanh nghiệp.**<br>_Lưu ý:_ Thời gian thực tập tại mỗi công ty có thể khác nhau, nhưng phải đảm bảo **tối thiểu 6 tuần làm việc full-time**. Sinh viên cần báo cáo định kỳ với giảng viên hướng dẫn. |
| **5** | **15/07 – 30/09** | Các sinh viên không tìm được cơ hội thực tập tại doanh nghiệp sẽ thực hiện **thực tập tại trường** cùng Thầy/Cô hướng dẫn hoặc với đối tác khác do Khoa sắp xếp. |
| **6** | **01/10 – 10/10** | **Sinh viên nộp báo cáo thực tập;** giảng viên hướng dẫn thực hiện đánh giá và chấm điểm. |
| **7** | **11/10 – 20/10** | Giảng viên nộp điểm về Khoa để tổng hợp và nhập hệ thống. |

---

### 📄 Mẫu báo cáo & Hướng dẫn hoàn thành học phần

Mỗi sinh viên cần viết **01 báo cáo thực tập** theo mẫu Khoa quy định:  
👉 **Tải biểu mẫu báo cáo của Khoa:** [TẠI ĐÂY (Google Drive)](https://drive.google.com/drive/folders/14Fm4yP-2Psj_qMpzI0pBARkcww1sblA3?usp=sharing)

#### 📝 Sinh viên cần nộp những gì để hoàn thành môn thực tập?

Để hoàn thành học phần Thực tập và được công nhận điểm, sinh viên cần thực hiện:

1. **Phiếu đánh giá kết quả thực tập (Có chữ ký & dấu công ty - 60%):**
   - Trong mẫu báo cáo thực tập của Khoa có sẵn **Trang nhận xét / Phiếu đánh giá kết quả thực tập**.
   - **Nếu thực tập tại Doanh nghiệp:** Sinh viên chỉ cần in riêng trang Phiếu đánh giá này để xin điểm số, nhận xét chi tiết và chữ ký của người hướng dẫn tại doanh nghiệp, kèm **dấu tròn xác nhận của công ty/doanh nghiệp**.
   - Sau đó, sinh viên scan (hoặc chụp rõ nét) trang Phiếu đánh giá này và **gộp (merge) trực tiếp vào trong bản mềm (file PDF)** của báo cáo thực tập.
   - **Nếu thực tập tại Trường:** Giảng viên hướng dẫn tại trường sẽ trực tiếp theo dõi, nhận xét và đánh giá cho điểm phần này.

2. **Nộp Báo cáo thực tập hoàn chỉnh (Bản mềm - 01 file PDF duy nhất):**
   - Sinh viên nộp bản báo cáo hoàn chỉnh (định dạng **PDF, tối đa 10 MB**, đã bao gồm trang Phiếu đánh giá có chữ ký và con dấu) trực tiếp trên hệ thống trong thời gian mở nộp (**01/10 – 10/10**).
   - Bản báo cáo này là cơ sở để Giảng viên hướng dẫn đánh giá và nhập đầy đủ cả 3 đầu điểm trên hệ thống: **Điểm tiến độ (20%)**, **Điểm báo cáo (20%)** và **Điểm đánh giá doanh nghiệp (60%)**. Sinh viên không cần nộp thêm phiếu giấy riêng.

---

### 📊 Cơ cấu điểm đánh giá học phần

- **20%:** Điểm báo cáo định kỳ / tiến độ (sinh viên chủ động liên hệ và báo cáo tiến độ với GVHD).
- **20%:** Điểm nội dung của bản báo cáo thực tập theo mẫu quy định (nộp bản mềm trên hệ thống).
- **60%:** Điểm đánh giá của phía doanh nghiệp (theo Phiếu đánh giá có chữ ký & dấu công ty được scan gộp trong file báo cáo) hoặc của Giảng viên hướng dẫn (nếu thực tập tại trường).`;

export const DEFAULT_STUDENT_FAQ = `## FAQ cho sinh viên

### 1. Em được đăng ký tối đa bao nhiêu nơi thực tập?
Mỗi sinh viên được đăng ký tối đa 05 nơi thực tập trong thời gian Khoa mở đăng ký.

### 2. Em có thể đăng ký công ty tự liên hệ không?
Có. Nếu công ty đã nằm trong danh sách thẩm định nội bộ của Khoa, đăng ký sẽ được duyệt tự động. Nếu chưa có, Khoa sẽ xem xét và duyệt thủ công.

### 3. Sau khi có kết quả phỏng vấn, em cần làm gì?
Em cần đăng nhập hệ thống và xác nhận đúng một nơi thực tập chính thức đã trúng tuyển trong thời hạn Khoa cho phép.

### 4. Nếu không trúng tuyển công ty nào thì sao?
Em có thể đăng ký thực tập tại trường. Nếu đã được giảng viên đồng ý, em chọn giảng viên đó; nếu chưa có GVHD, Khoa sẽ phân công sau.

### 5. Báo cáo nộp ở đâu và cần nộp những gì để hoàn thành học phần?
- **Phiếu đánh giá doanh nghiệp:** Sinh viên chỉ cần in riêng trang Phiếu đánh giá trong mẫu báo cáo của Khoa để xin điểm, nhận xét, chữ ký của người hướng dẫn và dấu của công ty. Sau đó scan và gộp trực tiếp vào file báo cáo PDF.
- **Nộp bản mềm trên hệ thống:** Nộp 01 file báo cáo PDF hoàn chỉnh (đã kèm trang Phiếu đánh giá) trực tiếp trên hệ thống để GVHD chấm cả 3 đầu điểm (20% tiến độ, 20% báo cáo, 60% doanh nghiệp). Không cần nộp phiếu giấy riêng.

### 6. Em thấy đăng ký bị từ chối thì xem lý do ở đâu?
Lý do hoặc nhận xét của Khoa được hiển thị trong hồ sơ đăng ký và trong mục Thông báo.`;

export const DEFAULT_LECTURER_FAQ = `## FAQ cho giảng viên

### 1. Giảng viên xem danh sách sinh viên được phân công ở đâu?
Giảng viên đăng nhập hệ thống bằng email VNU, trang chủ giảng viên sẽ hiển thị danh sách sinh viên được Khoa phân công hướng dẫn hoặc đồng hướng dẫn.

### 2. Giảng viên cần đánh giá những gì trên hệ thống?
Giảng viên nhập điểm quá trình, điểm báo cáo, điểm doanh nghiệp và nhận xét nếu có. Hệ thống tự tính điểm tổng kết theo cấu hình hiện tại.

### 3. Báo cáo của sinh viên được xử lý thế nào?
Sinh viên nộp file PDF trên hệ thống. Giảng viên xem trực tiếp báo cáo và chấm điểm (hệ thống tự động duyệt báo cáo khi nộp điểm) hoặc yêu cầu sinh viên nộp lại nếu cần chỉnh sửa.

### 4. Giảng viên có nhận thông báo trên website không?
Có. Các thông báo liên quan đến phân công hướng dẫn, báo cáo và thông báo chung từ Khoa được hiển thị ở biểu tượng chuông và trang Thông báo.

### 5. Giảng viên CN có được hướng dẫn chính không?
Theo nghiệp vụ hiện tại, giảng viên có tên chứa “CN” không được làm hướng dẫn chính, chỉ có thể là đồng hướng dẫn.

### 6. Khi cần điều chỉnh phân công hoặc điểm đã khóa thì làm gì?
Giảng viên liên hệ Khoa để được hỗ trợ mở khóa hoặc điều chỉnh theo quy trình quản lý của Khoa.`;

export const DEFAULT_LECTURER_GUIDE = `# Hướng dẫn sử dụng hệ thống cho giảng viên

Tài liệu này mô tả các chức năng chính dành cho giảng viên hướng dẫn thực tập trên hệ thống. Nội dung có thể được Khoa cập nhật theo từng đợt triển khai.

## 1. Đăng nhập và truy cập trang giảng viên

- Giảng viên đăng nhập bằng tài khoản email VNU đã có trong danh sách giảng viên của hệ thống.
- Sau khi đăng nhập, chọn **Trang giảng viên** từ avatar hoặc truy cập trang chủ dành cho giảng viên.
- Nếu tài khoản là quản trị viên đồng thời là giảng viên, hệ thống cung cấp nút chuyển đổi nhanh **Trang giảng viên** ngay trên thanh Header (cạnh avatar) và lối vào **Chấm điểm thực tập** trong menu avatar.

## 2. Xem danh sách sinh viên phụ trách

Tại trang giảng viên, khối **Sinh viên phụ trách** hiển thị các sinh viên đã được Khoa phân công cho giảng viên.

Các thông tin chính gồm:

- Mã sinh viên, họ tên, lớp khóa học và học phần.
- Vai trò hướng dẫn: **Hướng dẫn chính** hoặc **Đồng hướng dẫn**.
- Nơi thực tập chính thức nếu sinh viên đã xác nhận; riêng sinh viên thực tập tại trường sẽ hiển thị **Trường Đại học Công nghệ**.
- Thông tin liên hệ của sinh viên, gồm email VNU, email khác nếu có và số điện thoại.
- Trạng thái báo cáo.

## 3. Đánh dấu tình trạng sinh viên đã liên hệ

Mặc định sinh viên mới được phân công được xem là **chưa liên hệ** để giảng viên dễ theo dõi.

Giảng viên có thể:

- Tích **Đã liên hệ** khi sinh viên đã chủ động trao đổi hoặc giảng viên đã liên hệ được.
- Ghi chú nhanh tình trạng liên hệ, ví dụ: đã trao đổi đề tài, chưa phản hồi email, cần bổ sung thông tin công ty.
- Xuất danh sách XLSX để lưu hoặc xử lý ngoài hệ thống.

## 4. Trao đổi với sinh viên

Hệ thống hỗ trợ hai kiểu trao đổi:

### Chat riêng

- Mỗi sinh viên được phân công với giảng viên sẽ có một cuộc trò chuyện riêng.
- Dùng để trao đổi tiến độ, góp ý báo cáo, nhắc sinh viên bổ sung thông tin hoặc gửi file liên quan.

### Chat nhóm

- Mỗi giảng viên có một nhóm chat với toàn bộ sinh viên mình hướng dẫn.
- Dùng để gửi thông báo chung, hướng dẫn chung hoặc nhắc mốc thời gian cho cả nhóm.
- Sinh viên chỉ thấy nhóm của giảng viên đang hướng dẫn mình.

## 5. Gửi và quản lý file trong chat

Trong chat riêng và chat nhóm, người dùng có thể gửi file đính kèm.

Quy định mặc định:

- Hỗ trợ PDF, Word, Excel, PowerPoint, TXT, ZIP, JPG và PNG.
- Mỗi file tối đa 10 MB.
- Hệ thống có quota lưu trữ theo cuộc trò chuyện và quota upload theo ngày.
- Có thể xem trước file PDF/ảnh nếu trình duyệt hỗ trợ.
- Người gửi có thể **thu hồi** tin nhắn; nếu tin nhắn có file, file cũng được xóa khỏi kho lưu trữ.

## 6. Xem và xử lý báo cáo

Sinh viên nộp báo cáo PDF trên hệ thống trong thời gian Khoa mở nộp.

Giảng viên có thể:

- Xem trạng thái nộp báo cáo của từng sinh viên trong trang giảng viên.
- Báo cáo mặc định được xem là hợp lệ để chấm điểm. Khi giảng viên nộp điểm về Khoa, hệ thống tự động hoàn tất duyệt báo cáo.
- Yêu cầu sinh viên nộp lại nếu cần chỉnh sửa kèm ghi chú chi tiết (hoặc chủ động hủy yêu cầu nếu cần).

## 7. Chấm điểm thực tập

Chỉ **giảng viên hướng dẫn chính** có quyền nhập và nộp điểm cho sinh viên.

Trang **Chấm điểm thực tập** cho phép:

- Xem danh sách sinh viên mà giảng viên là hướng dẫn chính.
- Tải báo cáo nếu sinh viên đã nộp.
- Nhập điểm quá trình, điểm báo cáo và điểm đánh giá công ty hoặc giảng viên.
- Hệ thống tự tính điểm tổng kết theo công thức hiện tại: 20% quá trình, 20% báo cáo, 60% đánh giá công ty hoặc giảng viên.
- Nộp điểm trực tiếp về Khoa khi đã hoàn tất (có thể cập nhật lại điểm trước khi Khoa khóa bảng điểm).

Sau khi điểm đã khóa hoặc đã tổng hợp, nếu cần sửa điểm giảng viên liên hệ Khoa để được hỗ trợ theo quy trình.

## 8. Thông báo trên website

Giảng viên có thể xem thông báo từ biểu tượng chuông hoặc mục **Thông báo**.

Thông báo có thể bao gồm:

- Thông báo chung từ Khoa.
- Các thông báo liên quan đến báo cáo, điểm hoặc phân công.
- Câu trả lời cho câu hỏi FAQ nếu giảng viên gửi câu hỏi.

## 9. FAQ và gửi câu hỏi

Trang **FAQ** hiển thị nội dung câu hỏi thường gặp theo vai trò giảng viên.

Nếu chưa rõ quy trình hoặc gặp lỗi nghiệp vụ, giảng viên có thể gửi câu hỏi tại trang FAQ. Quản trị viên sẽ trả lời trên hệ thống; câu trả lời cũng được hiển thị trong mục thông báo.

## 10. Các lỗi thường gặp

| Tình huống | Cách xử lý |
| --- | --- |
| Không thấy sinh viên trong danh sách phụ trách | Kiểm tra lại phân công với Khoa; sinh viên có thể chưa được phân công GVHD trên hệ thống. |
| Không tải được báo cáo | Thử tải lại trang; nếu vẫn lỗi, liên hệ Khoa để kiểm tra file hoặc cấu hình lưu trữ. |
| Không nhập được điểm | Kiểm tra giảng viên có phải hướng dẫn chính hay không; đồng hướng dẫn không có quyền nhập điểm. |
| Không thấy nút chấm điểm | Tài khoản có thể chưa được nhận diện là giảng viên hoặc chưa có sinh viên hướng dẫn chính. |
| Cần sửa điểm đã nộp hoặc đã khóa | Liên hệ Khoa để mở khóa hoặc điều chỉnh theo quy trình. |

## 11. Khuyến nghị vận hành

- Kiểm tra danh sách sinh viên phụ trách ngay sau khi Khoa công bố phân công.
- Đánh dấu tình trạng liên hệ để tránh bỏ sót sinh viên.
- Dùng chat nhóm cho thông báo chung và chat riêng cho góp ý cá nhân.
- Tải và kiểm tra báo cáo trước hạn chấm điểm.
- Nộp điểm trực tiếp về Khoa khi đã hoàn tất đánh giá.`;

export const DEFAULT_PROJECT_PLAN = `# Kế hoạch triển khai các học phần Thực hành nghiên cứu — Học kỳ I, năm học 2026–2027

Khoa Công nghệ Thông tin thông báo kế hoạch tổ chức thực hiện hai học phần thuộc nhóm **Thực hành nghiên cứu** trong Học kỳ I, năm học 2026–2027, bao gồm **Dự án Khoa học (INT3131)** và **Dự án Công nghệ (INT3132)**.

## 1. Các mốc thời gian chính

| Giai đoạn | Thời gian thực hiện | Nội dung công việc |
| --- | --- | --- |
| Đăng ký và điều chỉnh tên đề tài | 00:00 ngày 07/09/2026 – 23:59 ngày 20/12/2026 | Sinh viên trao đổi với giảng viên hướng dẫn, nhập tên đề tài cho từng học phần trên hệ thống và gửi phê duyệt. Sinh viên chỉ được nộp bài sau khi tên đề tài được giảng viên hướng dẫn chính thông qua. |
| Triển khai thực hiện (Tuần 2 – Tuần 15) | 14/09/2026 – 20/12/2026 | Sinh viên làm việc trực tiếp dưới sự hướng dẫn của giảng viên và chủ động báo cáo tiến độ định kỳ 1–2 tuần một lần. |
| Nộp bộ sản phẩm cuối kỳ (Tuần 15) | 00:00 ngày 14/12/2026 – 23:59 ngày 20/12/2026 | Sinh viên nộp đầy đủ 01 tệp báo cáo PDF (tối đa 10 MB), 01 đường dẫn Google Drive chứa slide thuyết trình và 01 đường dẫn Google Drive chứa video trình diễn (demo) sản phẩm. |
| Đánh giá và nộp điểm (Tuần 15 – Tuần 16) | 00:00 ngày 14/12/2026 – 23:59 ngày 27/12/2026 | Giảng viên hướng dẫn và giảng viên nhận xét thực hiện đánh giá, nhập điểm và nhận xét về Khoa trong thời hạn quy định. |
| Ký xác nhận danh sách thi (Tuần 16) | 21/12/2026 – 27/12/2026 | Sinh viên thực hiện ký danh sách thi theo thông báo cụ thể của Khoa. |

## 2. Yêu cầu chuyên môn khi thực hiện với giảng viên hướng dẫn

- **Đối với hướng nghiên cứu, xây dựng mô hình (thường áp dụng cho Dự án Khoa học):** Sinh viên cần khảo sát các công trình liên quan, mô tả rõ dữ liệu và phương pháp nghiên cứu, triển khai các mô hình cơ sở (baseline), trình bày kết quả thực nghiệm và phân tích đóng góp đạt được.
- **Đối với hướng phát triển hệ thống, phần mềm (thường áp dụng cho Dự án Công nghệ):** Sinh viên cần khảo sát các giải pháp hoặc hệ thống tương tự, phân tích yêu cầu và tính năng, trình bày kiến trúc thiết kế, công nghệ sử dụng và kết quả kiểm thử hệ thống.
- **Phân công giảng viên hướng dẫn:** Những sinh viên chưa có giảng viên hướng dẫn tại thời điểm đầu kỳ vẫn có hồ sơ học phần trên hệ thống. Sinh viên cần theo dõi thông báo phân công của Khoa và chủ động liên hệ với giảng viên ngay sau khi có kết quả phân công.
- **Thực hiện theo nhóm đề tài:** Trường hợp nhiều sinh viên cùng tham gia một đề tài lớn, mỗi sinh viên vẫn phải nộp báo cáo độc lập và nêu rõ phần công việc, kết quả đóng góp của cá nhân.

## 3. Quy định về đề tài và bộ sản phẩm nộp cuối kỳ

- **Phê duyệt và chỉnh sửa tên đề tài:**
  - Nếu sinh viên chỉnh sửa tên đề tài sau khi đã được phê duyệt, tên đề tài mới sẽ chuyển về trạng thái chờ giảng viên hướng dẫn chính duyệt lại (trường hợp lưu giữ nguyên tên cũ thì kết quả duyệt trước đó không bị ảnh hưởng).
  - Nếu sinh viên đổi tên đề tài sau khi đã nộp bài, ngay khi tên đề tài mới được phê duyệt, sinh viên cần xác nhận nộp lại bộ sản phẩm theo đề tài mới (có thể sử dụng lại tệp PDF và các đường dẫn đã nộp nếu nội dung không thay đổi).
  - Giảng viên hướng dẫn chính có quyền duyệt hoặc điều chỉnh tên đề tài cho sinh viên trong thời gian từ khi mở khai báo đến hết thời hạn chấm điểm (27/12/2026). Nếu đề tài được duyệt sau thời hạn nộp bài chung (20/12/2026) nhưng vẫn trong thời hạn chấm điểm, hệ thống sẽ tự động mở quyền nộp bài bổ sung riêng cho sinh viên đó đến hết ngày 27/12/2026; quy định này không gia hạn thời gian tự sửa đề tài của sinh viên.
  - Sau khi học phần đã có điểm đánh giá đầu tiên, mọi điều chỉnh liên quan đến đề tài hoặc bài nộp đều phải thông qua Khoa để mở lại hồ sơ.
- **Yêu cầu khi nộp bài:**
  - Sinh viên tải trực tiếp tệp báo cáo PDF lên hệ thống (dung lượng tối đa 10 MB) và cung cấp đầy đủ hai đường dẫn Google Drive của slide thuyết trình và video trình diễn sản phẩm.
  - Trước khi xác nhận nộp bài, sinh viên có trách nhiệm mở quyền xem (Viewer) cho cả hai đường dẫn Google Drive để giảng viên hướng dẫn và giảng viên nhận xét có thể truy cập thuận lợi.

## 4. Quy định về đánh giá và công bố điểm

- **Cách tính điểm học phần:** Điểm tổng kết học phần được tính theo tỷ trọng **60% điểm của Giảng viên hướng dẫn (GVHD)** và **40% điểm của Giảng viên nhận xét (GVNX)**, làm tròn đến một chữ số thập phân. Điểm tổng kết chỉ được hình thành khi có đủ cả hai thành phần điểm trên cùng phiên bản bài nộp hiện hành.
- **Khóa bài nộp và chấm lại:** Khi một trong hai giảng viên nộp điểm đánh giá đầu tiên, tệp PDF và các đường dẫn bài nộp của sinh viên sẽ tự động được khóa. Trường hợp cần thay đổi bài nộp sau thời điểm này, Khoa sẽ mở lại dưới dạng một phiên bản mới và cả GVHD lẫn GVNX đều cần đánh giá lại trên phiên bản mới đó.
- **Tra cứu kết quả:** Hệ thống dùng để theo dõi tiến độ thực hiện và ý kiến góp ý của giảng viên; điểm tổng kết chính thức của học phần được công bố theo quy chế đào tạo tại Cổng thông tin Đào tạo của Nhà trường.`;

export const DEFAULT_PROJECT_LECTURER_GUIDE = `# Hướng dẫn sử dụng hệ thống cho Giảng viên — Nhóm học phần Thực hành nghiên cứu

Tài liệu này hướng dẫn Quý Thầy/Cô quy trình theo dõi sinh viên, phê duyệt đề tài và chấm điểm hai học phần **Dự án Khoa học (INT3131)** và **Dự án Công nghệ (INT3132)** trên hệ thống quản lý của Khoa Công nghệ Thông tin.

## 1. Truy cập danh sách sinh viên phụ trách

- Sau khi đăng nhập bằng tài khoản email VNU, Thầy/Cô chọn đúng học kỳ **Học kỳ I 2026–2027** và mở mục **Thực hành nghiên cứu**.
- Hệ thống chỉ hiển thị danh sách những sinh viên mà Thầy/Cô được phân công với vai trò **Giảng viên hướng dẫn chính (GVHD)**, **Đồng hướng dẫn** hoặc **Giảng viên nhận xét (GVNX)**. Thầy/Cô có thể sử dụng bộ lọc theo mã học phần (\`INT3131\`, \`INT3132\`), lớp học phần hoặc trạng thái đề tài để tra cứu nhanh.

## 2. Xem xét và phê duyệt tên đề tài

- Tại mục **Danh sách sinh viên**, **Giảng viên hướng dẫn chính** có thể:
  - Bấm **Duyệt đề tài** để phê duyệt trực tiếp tên đề tài sinh viên đã gửi.
  - Bấm **Sửa đề tài** nếu cần điều chỉnh lại câu chữ tên đề tài cho chuẩn xác (khi bấm **Lưu**, hệ thống tự động phê duyệt luôn tên đề tài mới).
- Giảng viên đồng hướng dẫn và Giảng viên nhận xét chỉ có quyền xem tên đề tài, không thực hiện thao tác phê duyệt.
- Sinh viên chỉ được phép nộp bộ sản phẩm cuối kỳ sau khi tên đề tài đã được phê duyệt. Khi sinh viên hoàn tất nộp bài, cả GVHD, Đồng hướng dẫn và GVNX đều có thể xem trực tiếp báo cáo PDF, slide thuyết trình và video trình diễn trên hệ thống.

## 3. Chấm điểm và nộp kết quả đánh giá

- Thời gian nhập và điều chỉnh điểm của đợt hiện tại: từ **00:00 ngày 14/12/2026** đến **23:59 ngày 27/12/2026**.
- Tại mục **Chấm điểm**, Thầy/Cô chọn từng sinh viên để xem trực tiếp cả 3 thành phần (**Báo cáo PDF**, **Slide thuyết trình**, **Video demo**) qua các tab ngay bên cạnh biểu mẫu nhập điểm (hoặc bấm **Mở trong tab mới** khi cần).
- Thầy/Cô nhập điểm theo thang điểm 10 cùng nhận xét chuyên môn vào đúng phần đánh giá theo vai trò được phân công (**GVHD chiếm 60%** hoặc **GVNX chiếm 40%**):
  - Bấm **Lưu điểm** để gửi kết quả đánh giá về Khoa cho sinh viên đang xem, hoặc bấm **Lưu & tiếp theo** để lưu và chuyển sang sinh viên kế tiếp.
  - Các nội dung đang gõ nhưng chưa bấm lưu chỉ mang tính tạm thời và chưa được ghi nhận về Khoa. Trong thời hạn chấm điểm và trước khi Khoa chốt khóa bảng điểm, Thầy/Cô vẫn có thể cập nhật lại điểm đã nộp.
- **Quyền xem điểm giữa các vai trò:** GVHD chính và GVNX đều có thể xem điểm đã nộp của nhau để đối chiếu. Giảng viên đồng hướng dẫn chỉ hỗ trợ theo dõi bài nộp, không xem và không nhập điểm đánh giá.
- **Phân biệt điểm trống và điểm 0:** Hệ thống không tự động chuyển các hồ sơ chưa chấm thành điểm \`0\`. Đối với trường hợp sinh viên bỏ học phần hoặc không nộp bài theo quy định, kính mong Thầy/Cô chủ động nhập điểm \`0\` kèm lý do cụ thể tại ô nhận xét.

## 4. Thay đổi bài nộp sau khi đã có điểm

- Ngay khi có điểm đánh giá đầu tiên từ GVHD hoặc GVNX, bài nộp của sinh viên sẽ tự động được khóa nhằm đảm bảo tính thống nhất giữa hai giảng viên đánh giá.
- Trong trường hợp đặc biệt cần cho phép sinh viên nộp lại bài, Khoa sẽ mở lại bài nộp dưới dạng một phiên bản mới. Khi đó, cả GVHD và GVNX đều cần thực hiện chấm lại trên phiên bản mới nhất; bài nộp và điểm của phiên bản cũ vẫn được hệ thống lưu lại để đối chiếu lịch sử.

## 5. Trao đổi với sinh viên và xử lý yêu cầu đổi GVHD

- **Kênh trao đổi trực tuyến:** Tại mục **Trao đổi**, mỗi giảng viên hướng dẫn có một nhóm trao đổi chung với toàn bộ sinh viên mình hướng dẫn trong đợt Thực hành nghiên cứu (bao gồm sinh viên ở các lớp khác nhau), đồng thời có cuộc trò chuyện riêng theo từng hồ sơ học phần của từng sinh viên.
- **Yêu cầu thay đổi GVHD:** Nếu sinh viên gửi yêu cầu chuyển sang giảng viên hướng dẫn khác (trước khi có điểm), thông báo sẽ xuất hiện ngay trên hồ sơ sinh viên và tại nút **Duyệt đổi GVHD** để Thầy/Cô hoặc Khoa xem xét phê duyệt.

## 6. Nguyên tắc phân công Giảng viên nhận xét

- Giảng viên nhận xét được Khoa phân công độc lập, không trùng với GVHD chính hoặc bất kỳ giảng viên đồng hướng dẫn nào của sinh viên đó.
- Số lượng bài nhận xét của mỗi giảng viên được cân đối chung trên toàn bộ hai học phần Dự án Khoa học và Dự án Công nghệ trong học kỳ, ưu tiên giảng viên cùng bộ môn với GVHD.`;

export const DEFAULT_PROJECT_STUDENT_FAQ = `## Câu hỏi thường gặp — Nhóm học phần Thực hành nghiên cứu

### 1. Em đăng ký đồng thời cả Dự án Khoa học (INT3131) và Dự án Công nghệ (INT3132) thì nộp bài như thế nào?
Mỗi học phần có hồ sơ, tên đề tài, giảng viên phụ trách, bộ sản phẩm nộp và điểm đánh giá hoàn toàn độc lập. Em cần chọn đúng từng học phần để đăng ký đề tài và nộp bài riêng, không sử dụng một lần nộp thay cho cả hai học phần.

### 2. Em chưa được phân công giảng viên hướng dẫn thì có đăng nhập hệ thống được không?
Có. Miễn là em đã có tên trong danh sách lớp do Khoa tiếp nhận, em vẫn đăng nhập và theo dõi được hồ sơ học phần của mình. Em vui lòng theo dõi thông báo phân công hoặc liên hệ Văn phòng Khoa để được hỗ trợ. Lưu ý rằng Khoa chỉ phân công giảng viên nhận xét sau khi hồ sơ đã có giảng viên hướng dẫn chính.

### 3. Khi nào em được nộp bài cuối kỳ và bộ sản phẩm cần những gì?
Em chỉ có thể nộp bài sau khi tên đề tài đã được Giảng viên hướng dẫn chính phê duyệt. Thời gian nộp bài chung từ **00:00 ngày 14/12/2026** đến **23:59 ngày 20/12/2026**, gồm đầy đủ 3 thành phần:
- 01 tệp báo cáo toàn văn định dạng **PDF** (dung lượng tối đa **10 MB**), tải trực tiếp lên hệ thống.
- 01 đường dẫn Google Drive tới **slide thuyết trình**.
- 01 đường dẫn Google Drive tới **video trình diễn (demo) sản phẩm**.

Trước khi bấm xác nhận nộp bài, em cần kiểm tra và cấp quyền xem (Viewer) cho cả hai đường dẫn Google Drive để giảng viên hướng dẫn và giảng viên nhận xét mở được tài liệu.

### 4. Em có thể chỉnh sửa tên đề tài hoặc nộp lại bài sau khi đã gửi không?
- **Về tên đề tài:** Em được phép khai báo và chỉnh sửa đến hết ngày **20/12/2026**. Mỗi khi gửi tên đề tài mới, trạng thái sẽ chuyển sang chờ GVHD chính duyệt. Nếu em đổi tên một đề tài đã được duyệt, đề tài sẽ cần được duyệt lại; nếu chỉ lưu lại nguyên tên cũ thì kết quả duyệt vẫn được giữ nguyên. Trường hợp em đã nộp bài theo tên cũ, sau khi tên đề tài mới được duyệt, em cần xác nhận nộp lại bộ sản phẩm theo đề tài mới (có thể dùng lại tệp PDF và các đường dẫn cũ nếu không thay đổi).
- **Về bài nộp:** Em được quyền cập nhật lại tệp PDF và đường dẫn trong thời hạn nộp bài khi chưa có giảng viên nào nhập điểm. Khi đã có điểm đánh giá đầu tiên, bài nộp sẽ tự động khóa; nếu có lý do chính đáng cần nộp lại, em cần liên hệ Khoa để mở lại bài nộp và cả hai giảng viên sẽ đánh giá lại trên phiên bản mới.

### 5. Nếu giảng viên hướng dẫn duyệt đề tài sau hạn nộp bài (20/12/2026) thì em nộp bài bằng cách nào?
Trong trường hợp GVHD chính duyệt hoặc sửa và duyệt đề tài sau thời hạn nộp bài chung (20/12/2026) nhưng vẫn nằm trong thời hạn chấm điểm, hệ thống sẽ tự động mở quyền nộp bài bổ sung riêng cho hồ sơ của em đến hết ngày **27/12/2026**. Quyền này chỉ áp dụng để nộp bài, không gia hạn thời gian tự chỉnh sửa đề tài của sinh viên.

### 6. Em muốn xin đổi giảng viên hướng dẫn thì thực hiện ở đâu?
Trước khi hồ sơ có điểm đánh giá, em có thể bấm nút **Yêu cầu thay đổi** ngay bên cạnh tên Giảng viên hướng dẫn trong trang hồ sơ học phần, chọn giảng viên đề xuất và nêu rõ lý do. Yêu cầu sẽ được chuyển tới giảng viên hướng dẫn hiện tại và Khoa để xem xét phê duyệt.

### 7. Em xem điểm tổng kết học phần ở đâu?
Trên hệ thống này, em có thể theo dõi trạng thái hồ sơ, tiến độ đánh giá và ý kiến góp ý của giảng viên. Điểm tổng kết chính thức của học phần được công bố theo quy chế đào tạo tại Cổng thông tin Đào tạo của Nhà trường.`;

export const DEFAULT_PROJECT_LECTURER_FAQ = `## Câu hỏi thường gặp dành cho Giảng viên — Thực hành nghiên cứu

### 1. Khi nào kết quả chấm điểm của tôi được ghi nhận chính thức về Khoa?
Các thông tin điểm và nhận xét đang nhập trên biểu mẫu chỉ được lưu tạm thời trên trình duyệt. Kết quả chỉ được gửi về Khoa khi Thầy/Cô bấm **Lưu điểm** hoặc **Lưu & tiếp theo**. Chỉ Giảng viên hướng dẫn chính (phần 60%) và Giảng viên nhận xét (phần 40%) mới có quyền nhập điểm trong thời gian mở chấm từ **14/12/2026** đến **27/12/2026**. Nếu Thầy/Cô chuyển sang sinh viên khác khi chưa bấm lưu, hệ thống sẽ hiển thị hộp thoại xác nhận để tránh mất dữ liệu đang nhập.

### 2. Vì sao tôi đã nhập điểm nhưng cột điểm tổng kết vẫn chưa hiển thị?
Điểm tổng kết học phần (60% GVHD + 40% GVNX) chỉ được hệ thống tính toán khi có đầy đủ điểm của cả Giảng viên hướng dẫn và Giảng viên nhận xét trên cùng phiên bản bài nộp hiện hành. Hệ thống không tự động gán điểm \`0\` cho phần điểm còn thiếu.

### 3. Khi sinh viên được Khoa mở lại để nộp phiên bản báo cáo mới, giảng viên cần xử lý thế nào?
Bài nộp và điểm đánh giá trước đó vẫn được hệ thống lưu lại trong lịch sử để đối chiếu. Tuy nhiên, để hoàn tất kết quả học phần trên phiên bản mới nhất, cả Giảng viên hướng dẫn và Giảng viên nhận xét đều cần thực hiện đánh giá lại đối với phiên bản mới này.

### 4. Giảng viên đồng hướng dẫn có được duyệt đề tài hoặc nhập điểm không?
Không. Giảng viên đồng hướng dẫn (bao gồm các cán bộ có học vị Cử nhân) được xem thông tin hồ sơ, tên đề tài và toàn bộ bài nộp để phối hợp hỗ trợ sinh viên, nhưng không thực hiện phê duyệt đề tài, không xem và không nhập điểm đánh giá. Quyền duyệt đề tài thuộc về Giảng viên hướng dẫn chính; quyền chấm điểm thuộc về Giảng viên hướng dẫn chính và Giảng viên nhận xét.`;

export const DEFAULT_STUDENT_GUIDE = `# Hướng dẫn sử dụng hệ thống cho Sinh viên — Nhóm học phần Thực tập

Tài liệu này hướng dẫn sinh viên các bước đăng ký nơi thực tập, xác nhận đơn vị tiếp nhận, nộp báo cáo cuối kỳ và theo dõi tiến độ thực hiện các học phần Thực tập (**INT4002**, **INT3508**, **INT4003**) trên hệ thống của Khoa Công nghệ Thông tin.

## 1. Đăng nhập và cập nhật hồ sơ cá nhân

- Sinh viên đăng nhập bằng tài khoản email VNU (\`@vnu.edu.vn\`) và kiểm tra đầy đủ thông tin cá nhân tại mục **Cập nhật hồ sơ** (họ tên, MSSV, lớp khóa học, số điện thoại liên hệ và học phần Thực tập đăng ký).
- Chọn đúng học kỳ và mở nhóm môn **Thực tập** tại **Trang chủ**.

## 2. Đăng ký nguyện vọng nơi thực tập

- Trong thời gian Khoa mở đăng ký, sinh viên chọn tối đa **05 nơi thực tập** trong danh sách doanh nghiệp đối tác hoặc tự nhập doanh nghiệp ngoài danh sách.
- Nếu có nguyện vọng thực tập tại trường, sinh viên đăng ký nơi thực tập là **Trường Đại học Công nghệ** và chủ động liên hệ xin ý kiến đồng ý của giảng viên Khoa CNTT.
- Khi cần thay đổi toàn bộ nguyện vọng trong thời gian mở đăng ký, sinh viên có thể hủy đăng ký hiện tại để đăng ký lại.

## 3. Xác nhận nơi thực tập chính thức và liên hệ GVHD

- Sau khi có kết quả tuyển chọn hoặc phỏng vấn, sinh viên đăng nhập hệ thống và xác nhận **01 nơi thực tập chính thức** trong thời hạn quy định.
- Ngay sau khi Khoa công bố phân công Giảng viên hướng dẫn (GVHD), sinh viên chủ động liên hệ với Thầy/Cô qua email hoặc mục **Trao đổi** trên hệ thống để báo cáo kế hoạch và tiến độ thực tập định kỳ.

## 4. Nộp báo cáo thực tập cuối kỳ

- Sinh viên tải biểu mẫu báo cáo của Khoa, hoàn thiện nội dung và gộp (merge) bản scan/ảnh rõ nét trang **Phiếu đánh giá kết quả thực tập** (có điểm, nhận xét, chữ ký người hướng dẫn và dấu tròn của doanh nghiệp nếu thực tập tại doanh nghiệp) vào chung **01 tệp PDF duy nhất** (dung lượng tối đa **10 MB**).
- Nộp tệp PDF trực tiếp tại mục **Báo cáo cuối kỳ** trong thời hạn Khoa quy định và kiểm tra lại bản xem trước trên hệ thống.

## 5. Trao đổi, Hỏi đáp và theo dõi kết quả

- Sử dụng mục **Trao đổi** để liên hệ trực tiếp với GVHD và mục **Hỏi đáp** để tra cứu FAQ hoặc gửi câu hỏi về Khoa.
- Theo dõi các thông báo mới tại biểu tượng chuông thông báo. Điểm tổng kết chính thức của học phần được công bố theo quy chế đào tạo tại **Cổng thông tin Đào tạo** của Nhà trường.`;

export const DEFAULT_PROJECT_STUDENT_GUIDE = `# Hướng dẫn sử dụng hệ thống cho Sinh viên — Nhóm học phần Thực hành nghiên cứu

Tài liệu này hướng dẫn sinh viên quy trình theo dõi hồ sơ, khai báo tên đề tài, nộp bộ sản phẩm cuối kỳ và trao đổi với giảng viên đối với hai học phần **Dự án Khoa học (INT3131)** và **Dự án Công nghệ (INT3132)** trên hệ thống quản lý của Khoa Công nghệ Thông tin.

## 1. Đăng nhập và truy cập hồ sơ học phần

- Sinh viên đăng nhập hệ thống bằng tài khoản email VNU (\`@vnu.edu.vn\`) đã có trong danh sách lớp học phần do Khoa tiếp nhận.
- Tại **Trang chủ**, sinh viên chọn học kỳ **Học kỳ I 2026–2027** và mở nhóm môn **Thực hành nghiên cứu**.
- Trường hợp đăng ký đồng thời cả **Dự án Khoa học (INT3131)** và **Dự án Công nghệ (INT3132)** trong cùng học kỳ, tại mục **Hồ sơ**, sinh viên chọn lần lượt từng thẻ trong khối **Hồ sơ học phần của tôi** để làm việc riêng cho từng học phần. Mỗi học phần có đề tài, giảng viên phụ trách và bộ sản phẩm nộp độc lập.
- Nếu sinh viên mới chỉ có tên trong danh sách lớp nhưng chưa được phân công giảng viên hướng dẫn (GVHD), sinh viên vẫn có thể đăng nhập theo dõi hồ sơ và cần cập nhật thông báo phân công từ Khoa.

## 2. Đăng ký và điều chỉnh tên đề tài

- Thời hạn khai báo và điều chỉnh tên đề tài: từ **00:00 ngày 07/09/2026** đến **23:59 ngày 20/12/2026**.
- Tại thẻ **1. Đề tài** trong trang **Hồ sơ**, sau khi đã trao đổi thống nhất định hướng thực hiện với GVHD, sinh viên nhập đầy đủ tên đề tài và bấm **Gửi GVHD duyệt**.
- Sinh viên theo dõi trạng thái phê duyệt hiển thị trên hồ sơ:
  - **Chờ GVHD duyệt:** Tên đề tài đã gửi và đang chờ Giảng viên hướng dẫn chính xem xét.
  - **Đã duyệt đề tài:** Giảng viên hướng dẫn chính đã thông qua; sinh viên đủ điều kiện để nộp bộ sản phẩm cuối kỳ khi tới thời hạn nộp bài.
- **Lưu ý khi chỉnh sửa tên đề tài:**
  - Nếu cần thay đổi tên đề tài sau khi đã được duyệt, sinh viên bấm **Đổi tên đề tài** để gửi lại tên mới. Tên đề tài mới sẽ chuyển về trạng thái chờ GVHD chính duyệt lại.
  - Nếu đổi tên đề tài sau khi đã nộp bài, ngay khi GVHD chính phê duyệt tên đề tài mới, sinh viên cần quay lại thẻ **2. Nộp bài** để xác nhận nộp lại bộ sản phẩm theo đề tài mới (có thể sử dụng lại tệp PDF và các đường dẫn đã nộp nếu nội dung không thay đổi).
  - Trường hợp GVHD chính duyệt đề tài sau hạn nộp bài chung (**20/12/2026**) nhưng vẫn trong thời gian chấm điểm, hệ thống tự động mở quyền nộp bài bổ sung cho hồ sơ của sinh viên đến hết ngày **27/12/2026**.
  - Sau khi học phần đã có điểm đánh giá đầu tiên, mọi thay đổi về đề tài hoặc bài nộp đều phải thông qua Khoa để xem xét mở lại hồ sơ.

## 3. Yêu cầu thay đổi Giảng viên hướng dẫn (khi cần thiết)

- Trước khi hồ sơ có điểm đánh giá, nếu có lý do chính đáng cần chuyển sang giảng viên hướng dẫn khác, sinh viên bấm nút **Yêu cầu thay đổi** bên cạnh tên Giảng viên hướng dẫn trong trang **Hồ sơ**.
- Sinh viên chọn giảng viên mới đề xuất, nêu rõ lý do và bấm **Gửi yêu cầu**. Đề nghị sẽ được chuyển tới GVHD hiện tại và Khoa xem xét phê duyệt.
- Trong thời gian yêu cầu đang chờ xử lý, sinh viên có thể bấm **Hủy yêu cầu** nếu không còn nhu cầu chuyển đổi. Sau khi yêu cầu được phê duyệt, nếu đề tài trước đó đã duyệt thì trạng thái đề tài sẽ tự động chuyển về chờ GVHD mới xem xét duyệt lại.

## 4. Nộp bộ sản phẩm cuối kỳ

- Thời hạn nộp bài chung: từ **00:00 ngày 14/12/2026** đến **23:59 ngày 20/12/2026**.
- Tại thẻ **2. Nộp bài**, sinh viên hoàn thiện đầy đủ 3 thành phần bắt buộc:
  1. **Báo cáo PDF:** Tải trực tiếp lên hệ thống, dung lượng tối đa **10 MB**.
  2. **Đường dẫn Google Drive chứa slide thuyết trình.**
  3. **Đường dẫn Google Drive chứa video trình diễn (demo) sản phẩm.**
- **Yêu cầu quan trọng về quyền truy cập Google Drive:** Trước khi xác nhận nộp bài, sinh viên bắt buộc mở quyền xem công khai (**Bất kỳ ai có đường dẫn — Người xem / Viewer**) cho cả hai tệp slide và video demo. Sinh viên có thể bấm **Kiểm tra quyền chia sẻ** để xác minh ngay; hệ thống cũng sẽ tự động kiểm tra lại và từ chối tiếp nhận nếu đường dẫn chưa mở quyền xem công khai hoặc sai định dạng tệp.
- Bấm **Xác nhận nộp bài** và kiểm tra lại đầy đủ cả 3 tab (**Báo cáo PDF**, **Slide thuyết trình**, **Video demo**) tại khung **Xem trước bản nộp**.
- Trong thời gian mở nộp bài và trước khi có điểm đánh giá đầu tiên, sinh viên vẫn có thể cập nhật lại tệp PDF hoặc các đường dẫn. Khi một trong hai giảng viên nộp điểm đầu tiên, bộ bài nộp sẽ tự động được khóa.

## 5. Trao đổi với giảng viên và gửi câu hỏi về Khoa

- **Trao đổi với giảng viên:** Mở biểu tượng trò chuyện (hoặc mục **Trao đổi**) để nhắn tin trực tiếp với GVHD theo từng hồ sơ học phần hoặc theo dõi các thông báo chung trong nhóm hướng dẫn của GVHD. Các góp ý chuyên môn của GVNX sẽ được hiển thị tại mục nhận xét trong hồ sơ khi có yêu cầu chỉnh sửa.
- **Hỏi đáp và hỗ trợ từ Khoa:** Tại mục **Hỏi đáp**, sinh viên có thể tra cứu các câu hỏi thường gặp hoặc gửi câu hỏi về học vụ, kỹ thuật tới Khoa. Các thông báo chính thức của Khoa và phản hồi câu hỏi được hiển thị tại biểu tượng chuông thông báo ở góc trên bên phải.

## 6. Theo dõi đánh giá và kết quả học phần

- Tại thẻ **3. Đánh giá & Điểm số**, sinh viên theo dõi thông tin GVHD, GVNX được phân công và tiến độ đánh giá (**Chờ đánh giá**, **Đang đánh giá**, **Đã hoàn tất đánh giá**).
- Điểm tổng kết học phần được tính theo tỷ trọng **60% điểm GVHD** và **40% điểm GVNX** trên cùng phiên bản bài nộp hiện hành.
- Điểm tổng kết chính thức của học phần được quản lý theo quy chế đào tạo và tra cứu tại **Cổng thông tin Đào tạo** của Nhà trường.

## 7. Một số tình huống thường gặp

| Tình huống | Cách xử lý |
| --- | --- |
| Không bấm được nút nộp bài dù đã mở đợt nộp | Kiểm tra xem tên đề tài đã được GVHD chính chuyển sang trạng thái **Đã duyệt đề tài** hay chưa. |
| Hệ thống báo **Cần nộp lại** sau khi đổi tên đề tài | Đợi GVHD chính duyệt tên đề tài mới, sau đó vào thẻ **2. Nộp bài** bấm **Xác nhận nộp bài** lại (có thể giữ nguyên tệp PDF đã tải lên). |
| Giảng viên phản hồi không mở được slide hoặc video | Mở lại tệp trên Google Drive, chuyển quyền chia sẻ sang chế độ xem (**Viewer**) cho mọi người có đường dẫn. |
| Cần chỉnh sửa bài nộp sau khi đã có điểm | Liên hệ trực tiếp Khoa để được xem xét mở lại hồ sơ dưới dạng phiên bản mới. |`;
