# App trên điện thoại

<sub>[English](../phone-app.md) · **Tiếng Việt** · [简体中文](../zh-CN/phone-app.md) · [日本語](../ja/phone-app.md) · [한국어](../ko/phone-app.md) · [Español](../es/phone-app.md) · [Português (Brasil)](../pt-BR/phone-app.md) · [Deutsch](../de/phone-app.md) · [Français](../fr/phone-app.md)</sub>

Afar chạy trong trình duyệt trên điện thoại, máy tính bảng và máy tính. Chỉ cần quét mã QR ghép thiết bị để mở app, không cần tải từ cửa hàng ứng dụng. Bạn cũng có thể thêm Afar vào Màn hình chính. Các ảnh dưới đây dùng dữ liệu minh họa trong chế độ demo của app.

## Màn hình chính và danh sách phiên trên máy tính

<img src="../media/screens/phone-home.webp" width="300" alt="Màn hình chính của DEV-LAPTOP có nút chọn từng máy tính, bộ lọc Tất cả dự án, mục Cần bạn với hai phiên đang chờ trả lời, các phiên Gần đây kèm nơi chạy, mục Dự án và ô mở phiên mới trong dự án site.">

- **Cần bạn** ở đầu màn hình liệt kê các phiên đang chờ bạn duyệt hoặc trả lời.
- **Gần đây** hiển thị phiên đang chạy và phiên gần đây, kèm tài khoản và nơi chạy (Terminal, Desktop hoặc VS Code).
- Nếu đã ghép với nhiều máy tính, chạm tên máy ở đầu màn hình để đổi máy. Chạm **Tất cả dự án** để chỉ xem những dự án bạn chọn.
- Để làm mới, kéo xuống từ đầu danh sách rồi thả ra khi vòng tròn quanh tên máy khép lại. Nếu kéo ngắn hơn, danh sách trở lại vị trí cũ.
- Nhấn giữ một phiên để ghim, đổi tên, lưu trữ hoặc xóa. Ghim chỉ lưu trên thiết bị bạn vừa dùng. Muốn xóa phiên đang làm việc hoặc cuộc trò chuyện còn tiến trình Claude Code đang chạy, bạn cần kết thúc nó trên máy tính trước. Sau khi xóa, phiên không còn trong danh sách hay kết quả tìm kiếm, kể cả khi tải lại.
- Chỉ phiên Claude Desktop có chức năng lưu trữ. Khi lưu trữ hoặc xóa phiên, Claude Desktop hỏi trên máy tính và điện thoại chờ bạn trả lời ở đó. Mở **Đã lưu trữ** trên màn hình chính để xem các phiên Desktop đã lưu trữ và chọn **Khôi phục**. Nếu bạn xóa chính phiên Claude Desktop mà Afar đang chạy bên trong, Desktop sẽ lưu trữ phiên đó vì nó không xóa phiên đang gửi yêu cầu.

<img src="../media/screens/phone-home-dark.webp" width="300" alt="Cùng màn hình chính trong giao diện tối.">

App tự dùng giao diện sáng hoặc tối theo điện thoại.

## Theo dõi phiên trực tiếp

<img src="../media/screens/phone-thread.webp" width="300" alt="Phiên checkout hiển thị phần code đã sửa, một migration đã chạy và câu trả lời của Claude đang hiện dần. Hai trong bốn việc đã xong. Ô soạn tin hiển thị Opus 5.5, Cao và Thủ công.">

Câu trả lời hiện dần khi Claude viết. Mỗi lần gọi công cụ đều hiển thị thao tác đã thực hiện. Chạm vào bước đó để xem chi tiết. Bạn có thể xem phần thay đổi của từng file, theo dõi tiến độ trong danh sách việc và mở phần suy nghĩ của Claude. Khối code và bảng hiển thị như trên máy tính.

- **Tin nhắn cũ** được tải khi bạn cuộn lên, tối đa 100 tin mỗi lần, cả trong phiên đang chạy lẫn cuộc trò chuyện đã đóng. Vị trí đang đọc được giữ nguyên.
- **Tải lại cuộc trò chuyện** bằng cách cuộn đến cuối, sau đó kéo dài lên trên qua tin mới nhất. Thao tác kéo ngắn gần ô soạn tin không tải lại.
- **Nghe câu trả lời.** Chạm vào biểu tượng loa dưới câu trả lời để nghe đọc bằng đúng ngôn ngữ của nó, chạm lần nữa để dừng. Phần đọc bỏ qua các khối mã và chỉ dùng giọng có sẵn trên điện thoại, nên nội dung không gửi đi đâu.
- **Lỗi và yêu cầu bị từ chối.** Nếu một lượt kết thúc do lỗi API, app hiển thị dòng báo lỗi màu đỏ của Claude Code với loại lỗi, mã trạng thái HTTP, chi tiết và gợi ý nếu lỗi có thể tự hết. Nếu yêu cầu bị từ chối, app hiển thị lý do và loại từ chối. Thông báo cũng dùng nguyên văn nội dung đó. Các dòng này chỉ xuất hiện khi bạn đang theo dõi phiên. Nếu mở lại cuộc trò chuyện sau đó, chúng sẽ không hiện.
- **Đóng bảng** bằng cách vuốt xuống từ tay nắm, tiêu đề hoặc vùng không cuộn được, như trên iOS.

## Duyệt yêu cầu

<img src="../media/screens/phone-approve.webp" width="300" alt="Điện thoại hỏi có cho chạy npm run migrate:dev trong ~/code/shop-api hay không. Chạm Yes để cho phép lần này, nhấn giữ lựa chọn thứ hai để cho phép lệnh migrate:dev về sau trong dự án hoặc chọn No.">

Khi Claude muốn dùng một công cụ, điện thoại hiển thị nguyên văn các lựa chọn cho yêu cầu đó theo đúng thứ tự trong hộp thoại Claude Code:

- **Yes** cho phép một lần gọi. Chạm để duyệt.
- **Yes, and don't ask again for ...** xuất hiện khi Claude Code đề xuất quy tắc cho yêu cầu đó. Nếu lựa chọn ghi quy tắc lâu dài vào cài đặt Claude Code cho dự án này hoặc mọi dự án, bạn cần nhấn giữ một lúc để tránh chạm nhầm. Với quy tắc chỉ áp dụng trong phiên, chạm một lần là đủ.
- **No, and tell Claude what to do differently** mở ô ghi chú. Để trống rồi gửi nếu bạn chỉ muốn từ chối.

Với công cụ không có giao diện riêng, chẳng hạn công cụ MCP, dữ liệu đầu vào hiện dưới tên công cụ. Nếu Claude ghi đè một file mà máy tính không thể so sánh vì file quá lớn hoặc không đọc được, app ghi rõ điều đó. Khi duyệt kế hoạch trên điện thoại, bạn có thể chọn **Yes, manually approve edits** để tự duyệt từng lần sửa hoặc **Tell Claude what to change** để yêu cầu sửa kế hoạch. Với các lựa chọn khác, hãy trả lời trong hộp thoại Claude Code trên máy tính.

Câu hỏi xuất hiện đồng thời trên máy tính. Afar dùng câu trả lời đến trước. Nếu điện thoại mất kết nối, yêu cầu vẫn chờ duyệt trong hộp thoại của Claude Code trên máy tính.

## Câu hỏi của Claude

<img src="../media/screens/phone-question.webp" width="300" alt="Chế độ cẩn thận hỏi có cho Claude mở pay.example.net trong profile Personal không. Lựa chọn hiện tại là cho phép trong phiên này. Bạn cũng có thể luôn cho phép example.net, từ chối lúc này hoặc chọn Khác. Nút Gửi câu trả lời xác nhận lựa chọn.">

Khi Claude hỏi, chọn một đáp án hoặc chọn **Khác** để tự viết câu trả lời, rồi chạm **Gửi câu trả lời**.

## Gửi prompt, ảnh và file

<img src="../media/screens/phone-composer.webp" width="300" alt="Menu dấu cộng trên ô soạn tin có Thêm ảnh, Thêm tệp (lưu vào uploads/ trong thư mục dự án) và Lệnh /.">
<img src="../media/screens/phone-slash.webp" width="300" alt="Gõ /rev để lọc danh sách lệnh còn /review và lệnh /deploy-preview của dự án.">

- Nhập tin nhắn rồi gửi. Tin nhắn cũng xuất hiện trong phiên trên máy tính.
- Chạm **+** để chụp ảnh, chọn ảnh từ thư viện hoặc đính kèm file bất kỳ đến 25 MB. File được lưu theo ngày trong `uploads/` của thư mục dự án.
- Gõ `/` để chọn lệnh có sẵn dùng được trên điện thoại, lệnh và skill của bạn hoặc của dự án. Những lệnh mở bảng chờ phím trong terminal, như `/usage` (cả `/cost`, `/stats`), `/skill-doctor` và `/release-notes`, được bỏ khỏi danh sách vì điện thoại không thể đóng bảng đó. Bạn có thể xem hạn mức trong bảng tùy chọn của phiên. Gõ riêng `/plan` để chuyển sang chế độ Lập kế hoạch như khi chọn từ menu.
- Để viết tin dài, kéo hoặc chạm tay nắm trên mép trên của ô nhập để mở rộng. Kéo xuống, chạm lần nữa hoặc gửi tin để thu nhỏ.
- Khi Claude đang làm việc, tin nhắn mới sẽ vào hàng chờ giống như tin bạn gõ trong terminal. Từ Claude Code 2.1.335, tin nhắn được chuyển ngay cho Claude Code và Claude đọc sau bước đang chạy. Với bản cũ hơn, máy tính giữ tin nhắn đến khi hết lượt. Chọn **Gửi ngay** để dừng bước hiện tại và gửi tin đó tiếp theo.
- **Sửa** và **Xóa** chỉ xuất hiện khi máy tính còn giữ tin nhắn vì Claude Code không thể trả lại tin đã nhận. Khi chọn **Xóa**, trạng thái hiện **Đang xóa** cho đến khi máy tính xác nhận. Nếu đã quá muộn, bong bóng tin nhắn sẽ báo **Claude Code đã nhận**.
- Nút dừng kết thúc lượt hiện tại giống phím Esc trong terminal, kể cả lệnh shell lẽ ra sẽ tiếp tục chạy dưới nền sau khi dừng. Các lệnh Claude chủ động khởi chạy dưới nền vẫn chạy. Bạn có thể dừng chúng từ [bảng Agent](#agent).

## Mô hình, mức nỗ lực và chế độ quyền

<img src="../media/screens/phone-session-sheet.webp" width="300" alt="Phiên Release notes 0.4 dùng Opus 5.5, chế độ Thủ công và mức nỗ lực Cao. Chế độ nhanh hiện Chưa rõ. Ngữ cảnh đã dùng 42%, hạn mức 5 giờ 83% và hạn mức tuần 31%. Thời điểm đặt lại nằm dưới từng thanh.">
<img src="../media/screens/phone-model.webp" width="300" alt="Danh sách mô hình gồm Mặc định (khuyên dùng) Opus 5.5, Opus 5.5 đang chọn, Fable 5.2, Sonnet 5.5, Haiku 5.5. Mục Mô hình khác có Opus 5.5 1M và Opus khi lập kế hoạch.">

Chạm nút phía trên ô soạn tin (chẳng hạn `Opus 5.5 · High · Manual`) để mở tùy chọn của phiên:

- **Mô hình** liệt kê theo đúng lệnh `/model` trong Claude Code, gồm **Mặc định (khuyên dùng)**, các mô hình hiện tại theo phiên bản và **Mô hình khác**.
- **Mức nỗ lực** và **Chế độ nhanh** xuất hiện nếu mô hình hỗ trợ. Sau khi đổi mô hình, mức nỗ lực để trống cho tới khi bước tiếp theo của phiên báo mức Claude Code thực sự dùng.
- **Chế độ quyền** hiển thị các lựa chọn máy tính cung cấp cho phiên đó. Trong Claude Desktop với Claude Code 2.1.335 trở lên, bạn có thể chọn mọi chế độ mà Desktop cho phép. Để chuyển sang chế độ ít hỏi hơn, trước tiên xác nhận trên điện thoại bằng khóa màn hình hoặc nhấn giữ, rồi duyệt trên máy tính. Trong terminal, điện thoại chỉ bật được chế độ Lập kế hoạch vì Claude Code không cho plugin đặt các chế độ khác cho phiên đang chạy.
- **Chế độ nhanh** hiện **Chưa rõ** nếu máy tính không đọc được cài đặt đó.
- Bảng cũng hiển thị mức sử dụng ngữ cảnh và từng hạn mức của gói do máy tính báo, dùng tên như trang sử dụng của Claude: **5 giờ**, **Tuần này**, **Hạn mức chi tiêu**. Mỗi hạn mức có thanh riêng và thời điểm đặt lại, ghi theo giờ nếu là hôm nay hoặc theo thứ trong tuần. Tài khoản chỉ có hạn mức tuần sẽ chỉ hiển thị hạn mức đó. Nếu phiên dừng vì chạm hạn mức, bạn sẽ thấy hạn mức nào và khi nào được đặt lại.
- Các thao tác khác gồm **Giữ màn hình sáng**, **Lệnh /**, **Chuyển sang tài khoản khác** ([Tài khoản](accounts.md)) và **Ẩn khỏi thiết bị**.

## Mở phiên mới

<img src="../media/screens/phone-new-session.webp" width="300" alt="Chọn nơi bắt đầu trên DEV-LAPTOP. Có thể chọn thư mục trên DEV-LAPTOP, tạo Thư mục mới hoặc chọn dự án site, dev, shop-api, tools, garden hay sketchbook theo đường dẫn hiển thị.">

Chạm ô cuối màn hình chính để mở **Phiên mới**. Màn hình hiện thư mục, mô hình và chế độ quyền. Chạm tên thư mục để chọn dự án khác, duyệt thư mục trên máy tính hoặc tạo thư mục mới. Khi có cả Claude Desktop và terminal, bạn có thể chọn nơi mở phiên. Nếu Claude Code chưa tin cậy thư mục, bạn sẽ được hỏi trước. Bạn cũng có thể tiếp tục một cuộc trò chuyện đã đóng trên máy tính.

- **Ảnh và file** đính kèm bằng **+** sẽ đi cùng tin nhắn đầu tiên và được lưu trong thư mục của phiên mới như với các tin nhắn khác.
- **Thư mục chưa bật Afar.** Khi mở phiên terminal từ điện thoại trong thư mục chưa bật Afar, Afar chỉ được bật cho riêng phiên đó bằng tùy chọn `--settings` của Claude Code, không ghi file cài đặt. Claude Desktop không có tùy chọn theo phiên nên sẽ từ chối mở và nêu lý do. Thư mục có cài đặt riêng tắt Afar cũng bị từ chối.
- **Chế độ quyền.** Menu dùng thứ tự và tên chế độ như Claude Desktop. Chế độ mặc định của Claude Code hiện là **Thủ công**. Nếu máy tính khuyên dùng chế độ Tự động, mục đó hiện **Tự động (Khuyên dùng)**. Chế độ nào máy tính không thể mở từ đây sẽ bị làm mờ kèm lý do. Với terminal, **Tự động** và **Bỏ qua mọi quyền** chỉ xuất hiện sau khi bạn đã chấp nhận từng chế độ trong Claude Code trên máy tính. Claude Desktop chỉ mở phiên ở chế độ không cao hơn chế độ của phiên đang chạy Afar và không bao giờ mở ở chế độ **Không hỏi**.

## Agent

<img src="../media/screens/phone-agents.webp" width="300" alt="Thanh đầu phiên báo 3 agent đang chạy. Bảng Agent liệt kê việc chạy kiểm thử checkout, tìm đoạn code làm tròn và kiểm tra tài liệu API. Việc cuối chạy nền. Mỗi việc có loại và thời gian đã chạy.">

Khi Claude chạy agent con, thanh ở đầu phiên cho biết bao nhiêu agent đang làm việc. Chạm vào đó để xem từng agent, kể cả agent chạy nền, rồi mở các bước đã thực hiện.

Bảng này cũng liệt kê các lệnh và tác vụ theo dõi đang chạy nền. Mở một mục để xem phần cuối của đầu ra, với hai nút **Tải lại** và **Dừng**. Lệnh dừng tuân theo quy tắc cấp quyền của Claude Code. Điện thoại sẽ báo nếu quy tắc chặn lệnh hoặc chưa có đầu ra để xem. Nếu một phiên đang rảnh nhưng vẫn có agent hoặc lệnh chạy nền, màn hình chính sẽ hiển thị thông tin này ngay dưới tên phiên.

## File

<img src="../media/screens/phone-files.webp" width="300" alt="Bảng Tệp có mục Claude đã sửa với README.md và src/cart.ts. Bên dưới là Tất cả tệp với các thư mục docs và src, ô Tìm theo tên và ghi chú rằng tệp gửi đi được lưu trong uploads/ theo từng ngày.">

Chạm nút hình thư mục ở đầu phiên để mở bảng **Tệp**. Các file Claude đã sửa nằm trên cùng, tiếp theo là toàn bộ thư mục dự án với ô tìm theo tên.

## Dùng Chrome trong phiên

<img src="../media/screens/phone-chrome.webp" width="300" alt="Claude báo đang dùng profile Chrome Work. Các bước đã mở rộng hiển thị lần mở trang giá, ảnh chụp giá theo tháng và theo năm cùng lần bấm chọn Yearly.">

Sau khi [kết nối Chrome](chrome.md), từng thao tác trình duyệt cùng ảnh chụp màn hình sẽ xuất hiện trong phiên.

## Trên trình duyệt máy tính

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../media/screens/desktop-dark.webp">
  <img src="../media/screens/desktop-light.webp" width="100%" alt="Giao diện máy tính có thanh bên với Phiên mới, Tìm phiên (Ctrl K) và các phiên theo dự án. Ở giữa là phiên có lệnh đang chờ duyệt, với hướng dẫn bấm số để chọn rồi bấm Enter. Bảng Môi trường có Máy tính này, Ngữ cảnh và hạn mức, Danh sách việc, Kết quả và Phiên.">
</picture>

Trên màn hình rộng, app hiển thị:

- **Thanh bên** nhóm các phiên theo dự án, kèm **Phiên mới** và **Tìm phiên** (Ctrl K).
- Phiên đang mở ở giữa. Khi duyệt, bấm phím số để chọn rồi bấm Enter.
- Bảng bên phải có **Môi trường** (máy tính, ngữ cảnh và hạn mức, danh sách việc, kết quả, thao tác với phiên) và **Tệp**.
- Di chuột lên một phiên rồi bấm **…** để ghim, đổi tên, lưu trữ hoặc xóa. Để làm mới, bấm nút ở đầu màn hình hoặc nhấn Alt+R (⌥+R trên Mac).
- Menu tài khoản hiển thị từng hạn mức của gói kèm thanh và ngày đặt lại, giống bảng tùy chọn phiên.

Ghép trình duyệt bằng `/afar pair link` hoặc mở liên kết dưới mã QR trong bảng `/afar`.

## Thông báo

Afar thông báo khi Claude cần bạn quyết định hoặc đã làm xong, trừ lúc bạn đang thao tác trên máy tính. Thông báo yêu cầu app chạy qua https. Relay qua http thường không hỗ trợ. Trên iPhone, bạn cần iOS 16.4 trở lên và mở Afar từ Màn hình chính. Màn hình khóa chỉ hiển thị thông báo chung, trừ khi bạn bật hiển thị chi tiết trong cài đặt của app.

## Khóa app

Bạn có thể bật khóa app ngay sau khi ghép hoặc bật sau trong cài đặt. Khi mở lại sau 5 phút rời app, Afar sẽ yêu cầu Face ID, vân tay hoặc mật mã thiết bị.

## Ngôn ngữ

App dùng ngôn ngữ của điện thoại hoặc ngôn ngữ bạn chọn trong cài đặt. Có chín lựa chọn: English, Tiếng Việt, 简体中文, 日本語, 한국어, Español, Português (Brasil), Deutsch và Français.

## Dùng nhiều máy tính và thiết bị

Bạn có thể ghép một điện thoại với nhiều máy tính rồi chuyển máy từ màn hình chính, hoặc ghép nhiều điện thoại và trình duyệt với cùng một máy tính. Để thêm máy, chạm **Ghép thêm máy tính** trong cài đặt của app rồi quét mã QR từ `/afar` trên máy đó. Máy mới nằm chung trong app bạn đang dùng, kể cả khi máy đó có relay và địa chỉ riêng. Máy tính liệt kê từng thiết bị và lần kết nối gần nhất. Bạn có thể gỡ thiết bị từ phía nào cũng được. Thiết bị không dùng trong 30 ngày sẽ tự bị gỡ.

## Khi app báo “Không còn ghép đôi”

Nếu máy tính đã gỡ thiết bị này hoặc thông tin ghép bị đặt lại, app báo **Không còn ghép đôi**. Chạm **Ghép lại** rồi quét mã mới từ `/afar` trên máy tính.
