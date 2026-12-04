// ===== 1. 마우스를 따라다니는 스포트라이트 =====
const spotlight = document.getElementById('spotlight');
window.addEventListener('pointermove', e => {
  spotlight.style.background =
    `radial-gradient(600px at ${e.clientX}px ${e.clientY}px, rgba(29, 78, 216, 0.15), transparent 80%)`;
});

// ===== 2. 지금 보고 있는 섹션을 왼쪽 메뉴에 표시 =====
const links = document.querySelectorAll('.nav-link');
const sections = document.querySelectorAll('.section');

function updateActive() {
  let current = sections[0].id;
  sections.forEach(sec => {
    if (sec.getBoundingClientRect().top <= window.innerHeight * 0.35) current = sec.id;
  });
  // 페이지 맨 아래에 닿으면 마지막 섹션
  if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 2) {
    current = sections[sections.length - 1].id;
  }
  links.forEach(link =>
    link.classList.toggle('active', link.getAttribute('href') === '#' + current)
  );
}
window.addEventListener('scroll', updateActive, { passive: true });
updateActive();
