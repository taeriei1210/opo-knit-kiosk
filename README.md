# 오포중학교 뜨개부 키오스크

동아리 발표회에서 쓰는 판매용 웹앱입니다. 크롬북 한 대에서 작동하고, 한 번 연 뒤에는 인터넷이 없어도 열립니다.

- 가게: https://taeriei1210.github.io/opo-knit-kiosk/
- 크롬북 시험: https://taeriei1210.github.io/opo-knit-kiosk/test.html

## 데이터

상품, 판매 기록, 계좌 정보, 비밀번호는 모두 크롬북의 브라우저 안에만 저장합니다. 이 저장소에는 들어 있지 않습니다. 브라우저 데이터를 지우면 함께 사라지므로, 관리자 화면의 설정에서 백업 파일을 저장해 두세요. 비밀번호를 잊으면 되찾을 수 없습니다.

## 고치기

빌드 과정이 없습니다. 파일을 고친 뒤 `sw.js`의 `VERSION`을 바꿔야 크롬북에 새 내용이 내려갑니다. 새 버전은 앱을 닫았다가 다시 열 때 적용됩니다.

```bash
npm test
```

## 함께 쓴 것

- [U²-Net](https://github.com/xuebinqin/U-2-Net) `u2netp` 모델 (Apache-2.0): 사진 배경 지우기
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 1.20.1 (MIT)
- [Gothic A1](https://fonts.google.com/specimen/Gothic+A1) (OFL-1.1)
