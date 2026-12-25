# 사이트 영상 만들기

`docs/assets/how`(사용법 6개)와 `docs/assets/guide`(설치·업데이트 6개), 소개 영상을 다시 뽑는 도구.
`extension/`의 실제 화면을 띄워 찍으므로, 확장 화면이 바뀌면 다시 실행하기만 하면 된다.

    node motion/site/render.js                # 사용법·설치·업데이트 12개
    node motion/site/render.js rec u2         # 이름을 골라서
    node motion/site/render.js --still rec 3  # 3초 지점 한 장만 still-rec.png로
    node motion/site/promo.js                 # 소개 영상 2개 (motion/promo, motion/promo-mobile)

Playwright(Chromium)와 ffmpeg가 필요하다. 장면은 `scenes.js`, 가짜 브라우저 기능은 `stub.js`.
