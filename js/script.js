/**
 * SUGR® — Urban Streetwear
 * Reveal progresivo de los productos al entrar en el viewport.
 * Interacciones: selector de tallas, gate 047, RESERVE + toast y nav móvil.
 */
const TALLY_FORM_URL = "https://tally.so/r/WJz19Q"; // TODO: URL real del formulario Tally
const CODE_047 = "SUGR047";
const UNLOCK_KEY = "sugr_047_unlocked";

document.addEventListener("DOMContentLoaded", () => {
  const items = document.querySelectorAll(".fade-in");

  // Accesibilidad: si el usuario prefiere menos movimiento, mostramos todo.
  const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;

  // Fallback para navegadores sin IntersectionObserver.
  if (prefersReducedMotion || !("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("visible"));
  } else {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("visible");
            // La animación es de entrada: dejamos de observar el elemento.
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1 },
    );

    items.forEach((el) => observer.observe(el));
  }

  // 1. Size Selection Logic
  document.querySelectorAll(".size-selector").forEach((selector) => {
    const buttons = selector.querySelectorAll(".size-btn");

    // Estado inicial accesible (coherente con la clase .active del HTML).
    buttons.forEach((btn) =>
      btn.setAttribute(
        "aria-pressed",
        btn.classList.contains("active") ? "true" : "false",
      ),
    );

    buttons.forEach((btn) => {
      btn.addEventListener("click", () => {
        buttons.forEach((b) => {
          b.classList.remove("active");
          b.setAttribute("aria-pressed", "false");
        });
        btn.classList.add("active");
        btn.setAttribute("aria-pressed", "true");
      });
    });
  });

  // 2. Toast reutilizable, gate 047 y reservas
  const toast = document.getElementById("cart-toast");
  const toastMessage = document.getElementById("toast-message");
  const TOAST_DURATION = 2500;
  let toastTimeout;

  const showToast = (message, duration = TOAST_DURATION) => {
    if (!toast || !toastMessage) return;

    toastMessage.textContent = message;
    toast.classList.add("visible");

    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      toast.classList.remove("visible");
    }, duration);
  };

  const lockPanel = document.getElementById("lock-047");
  const lockForm = document.getElementById("lock-form");
  const lockInput = document.getElementById("lock-code");
  const lockError = document.getElementById("lock-error");
  const dropGrid = document.querySelector("#drops .grid-wrapper");

  const unlock = () => {
    if (dropGrid) dropGrid.classList.remove("is-locked");
    if (lockPanel) lockPanel.classList.add("is-unlocked");
    if (lockError) lockError.textContent = "";
    if (lockInput) {
      lockInput.removeAttribute("aria-invalid");
      lockInput.value = "";
    }

    try {
      sessionStorage.setItem(UNLOCK_KEY, "1");
    } catch (error) {
      // sessionStorage puede estar bloqueado (modo privado); el resto sigue funcionando.
    }
  };

  let alreadyUnlocked = false;
  try {
    alreadyUnlocked = sessionStorage.getItem(UNLOCK_KEY) === "1";
  } catch (error) {
    alreadyUnlocked = false;
  }

  if (alreadyUnlocked) {
    unlock();
  } else {
    const code = new URLSearchParams(window.location.search).get("code");
    if (code && code.trim().toUpperCase() === CODE_047) {
      unlock();
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete("code");
        history.replaceState(
          null,
          "",
          `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`,
        );
      } catch (error) {
        // Si el navegador bloquea replaceState, el desbloqueo ya está aplicado.
      }
    }
  }

  if (lockForm && lockInput && lockError) {
    lockForm.addEventListener("submit", (event) => {
      event.preventDefault();

      if (lockInput.value.trim().toUpperCase() === CODE_047) {
        unlock();
        return;
      }

      lockError.textContent = "Invalid code";
      lockInput.setAttribute("aria-invalid", "true");
      lockInput.classList.remove("shake");
      void lockInput.offsetWidth; // reinicia la animación si se repite el error
      lockInput.classList.add("shake");
      lockInput.focus();
    });

    lockInput.addEventListener("input", () => {
      if (lockError.textContent) lockError.textContent = "";
      lockInput.removeAttribute("aria-invalid");
    });
  }

  document.querySelectorAll(".reserve-btn").forEach((btn) => {
    btn.addEventListener("click", (event) => {
      event.preventDefault();

      const card = btn.closest(".product-item");
      const activeSize = card ? card.querySelector(".size-btn.active") : null;
      const model = btn.dataset.model || "";
      const size = activeSize ? activeSize.textContent.trim() : "";

      if (TALLY_FORM_URL.includes("CAMBIAR_ESTO")) {
        showToast("Formulario de reserva sin configurar todavía");
        return;
      }

      const reserveUrl = `${TALLY_FORM_URL}?model=${encodeURIComponent(model)}&size=${encodeURIComponent(size)}`;
      window.open(reserveUrl, "_blank", "noopener");
    });
  });

  // 3. Mobile Bottom Nav: estado activo al navegar entre secciones
  const mobileNavItems = document.querySelectorAll(
    ".mobile-bottom-nav .nav-item",
  );
  mobileNavItems.forEach((item) => {
    item.addEventListener("click", () => {
      mobileNavItems.forEach((navItem) => {
        navItem.classList.remove("active");
        navItem.removeAttribute("aria-current");
      });
      item.classList.add("active");
      item.setAttribute("aria-current", "true");
    });
  });

  // 4. "Notify Me" Feedback (Next Drop): no añade al carrito, solo confirma
  //    el registro con un estado temporal. Usamos una clase (no estilos
  //    inline) para no romper el :hover definido en CSS.
  document.querySelectorAll(".notify-btn").forEach((btn) => {
    const label = btn.querySelector(".btn-text");
    if (!label) return;

    const originalText = label.textContent;
    let resetTimeout;

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      clearTimeout(resetTimeout);

      label.textContent = "REGISTERED ✓";
      btn.classList.add("registered");

      resetTimeout = setTimeout(() => {
        label.textContent = originalText;
        btn.classList.remove("registered");
      }, 2000);
    });
  });

  // 5. SUGR CULTURE: vídeo silenciado en loop que solo corre mientras está en
  //    pantalla (ahorra datos y batería). El sonido se activa a demanda: al
  //    activarlo rompemos el loop para poder detectar el final del clip y
  //    devolver el vídeo a su estado inicial (mute + loop).
  const cultureWrap = document.querySelector(".culture-video-wrap");
  const cultureVideo = document.getElementById("culture-video");
  const soundToggle = document.getElementById("sound-toggle");

  if (cultureVideo) {
    const playCultureVideo = () => {
      const playback = cultureVideo.play();
      // El navegador puede rechazar el play() (política de autoplay): no es un error.
      if (playback && typeof playback.catch === "function") {
        playback.catch(() => {});
      }
    };

    // Estado inicial del botón: vídeo muteado y en loop.
    const resetSoundButton = () => {
      if (!soundToggle) return;
      soundToggle.textContent = "SOUND ON";
      soundToggle.classList.remove("active");
      soundToggle.setAttribute("aria-pressed", "false");
    };

    // Fin del clip con sonido: volvemos al loop silenciado desde el principio.
    const resetCultureVideo = () => {
      cultureVideo.muted = true;
      cultureVideo.loop = true;
      cultureVideo.currentTime = 0;
      resetSoundButton();
      playCultureVideo();
    };

    // Con movimiento reducido no hay autoplay: el vídeo se queda en su primer
    // fotograma y solo se reproduce si el usuario pulsa el botón de sonido.
    if (!prefersReducedMotion && cultureWrap && "IntersectionObserver" in window) {
      const cultureObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              playCultureVideo();
            } else {
              cultureVideo.pause();
            }
          });
        },
        { threshold: 0.25 },
      );

      cultureObserver.observe(cultureWrap);
    }

    cultureVideo.addEventListener("ended", resetCultureVideo);

    if (soundToggle) {
      soundToggle.addEventListener("click", () => {
        const soundEnabled =
          soundToggle.getAttribute("aria-pressed") === "true";

        if (soundEnabled) {
          // Desactivar sonido: de vuelta al loop silenciado.
          cultureVideo.muted = true;
          cultureVideo.loop = true;
          resetSoundButton();
          return;
        }

        // Activar sonido: sin loop para poder detectar el final del vídeo.
        cultureVideo.muted = false;
        cultureVideo.loop = false;
        playCultureVideo();
        soundToggle.textContent = "SOUND OFF";
        soundToggle.classList.add("active");
        soundToggle.setAttribute("aria-pressed", "true");
      });
    }
  }

  // 6. Catálogo 047: loop en vídeo al hover (FLAMENCO y CARPAS). Mismo patrón
  //    anti-hueco que el swap: el vídeo se funde encima del frontal, que nunca
  //    pierde opacidad. Sin IntersectionObserver ni autoplay: con
  //    preload="none" el mp4 no se descarga hasta el primer hover, y al salir
  //    se pausa y vuelve al fotograma 0.
  document.querySelectorAll(".product-loop").forEach((video) => {
    const card = video.closest(".product-item");
    if (!card) return;

    card.addEventListener("mouseenter", () => {
      const playback = video.play();
      // El navegador puede rechazar el play() (política de autoplay): no es un error.
      if (playback && typeof playback.catch === "function") {
        playback.catch(() => {});
      }
    });

    card.addEventListener("mouseleave", () => {
      video.pause();
      video.currentTime = 0;
    });
  });
});
