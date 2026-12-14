const pdfjsVersion = '4.10.38';
const pdfjsUrl = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsVersion}/pdf.min.mjs`;
const pdfjsWorkerUrl = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsVersion}/pdf.worker.min.mjs`;
const pdfUrl = 'Portifolio_CAE.pdf';
const watermarkText = 'Não pagou ainda :)';

// Desenha a marca d'água diretamente no canvas, por cima da página renderizada.
function drawWatermark(context, width, height) {
    const angle = -Math.atan2(height, width);
    const diagonal = Math.hypot(width, height);

    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.translate(width / 2, height / 2);
    context.rotate(angle);

    let fontSize = diagonal / 12;
    context.font = `700 ${fontSize}px "Helvetica Neue", Arial, sans-serif`;
    const textWidth = context.measureText(watermarkText).width;
    if (textWidth > diagonal * 0.8) {
        fontSize *= (diagonal * 0.8) / textWidth;
        context.font = `700 ${fontSize}px "Helvetica Neue", Arial, sans-serif`;
    }

    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.lineJoin = 'round';
    context.lineWidth = Math.max(1, fontSize / 18);
    context.globalAlpha = 0.35;
    context.strokeStyle = '#ffffff';
    context.strokeText(watermarkText, 0, 0);
    context.globalAlpha = 0.25;
    context.fillStyle = '#3a3a3a';
    context.fillText(watermarkText, 0, 0);
    context.restore();
}

const translations = {
    pt: {
        pageDescription: 'Pré-visualização do documento.',
        back: 'Voltar ao portfólio principal',
        contactWhatsApp: 'Falar comigo no WhatsApp',
        hint: 'Percorre o documento fazendo scroll pela página.',
        loading: 'A preparar o documento…',
        loadError: 'Não foi possível abrir o documento. Verifica a ligação à internet e tenta novamente.',
        pageLabel: 'Página'
    },
    en: {
        pageDescription: 'Document preview.',
        back: 'Back to main portfolio',
        contactWhatsApp: 'Contact me on WhatsApp',
        hint: 'Scroll down the page to browse the document.',
        loading: 'Preparing the document…',
        loadError: 'Could not open the document. Check your internet connection and try again.',
        pageLabel: 'Page'
    }
};

const browserLanguages = navigator.languages.length
    ? navigator.languages
    : [navigator.language];
const preferredLanguage = browserLanguages
    .map((language) => language.toLowerCase().split('-')[0])
    .find((language) => language === 'pt' || language === 'en');
let language = preferredLanguage || 'pt';
const pageStates = new Map();
let pdfDocument;

function setLanguage(nextLanguage) {
    language = nextLanguage;
    const strings = translations[language];
    document.documentElement.lang = language === 'pt' ? 'pt-MZ' : 'en';

    document.querySelectorAll('[data-i18n]').forEach((element) => {
        const translation = strings[element.dataset.i18n];

        if (element instanceof HTMLMetaElement) {
            element.content = translation;
        } else {
            element.textContent = translation;
        }
    });

    const toggle = document.querySelector('.language-toggle');
    toggle.textContent = language === 'pt' ? 'EN' : 'PT';
    toggle.setAttribute(
        'aria-label',
        language === 'pt' ? 'Switch language to English' : 'Mudar idioma para português'
    );

    document.querySelector('#reader-status').textContent = strings.loading;
    pageStates.forEach((state) => {
        const label = state.sheet.querySelector('.sheet-label');
        label.textContent = `${strings.pageLabel} ${state.pageNumber} / ${pdfDocument.numPages}`;
        state.sheet.setAttribute('aria-label', `${strings.pageLabel} ${state.pageNumber}`);
        state.canvas.setAttribute('aria-label', `${strings.pageLabel} ${state.pageNumber}`);
    });
}

setLanguage(language);

document.querySelector('.language-toggle').addEventListener('click', () => {
    setLanguage(language === 'pt' ? 'en' : 'pt');
});

const portfolioPages = document.querySelector('#portfolio-pages');
const errorMessage = document.querySelector('.reader-error');
let pageObserver;

function showPageError(error, state) {
    if (error.name === 'RenderingCancelledException') {
        return;
    }

    console.error(`Unable to render document page ${state.pageNumber}:`, error);
    errorMessage.textContent = translations[language].loadError;
    errorMessage.hidden = false;
}

function releasePage(state) {
    state.generation += 1;
    if (state.renderTask) {
        state.renderTask.cancel();
        state.renderTask = null;
    }

    if (state.canvas.width || state.canvas.height) {
        state.canvas.width = 0;
        state.canvas.height = 0;
    }
    state.rendered = false;
    state.page?.cleanup();
}

async function renderPage(state) {
    if (state.rendering || state.rendered || !state.active) {
        return;
    }

    state.rendering = true;
    const generation = ++state.generation;

    try {
        const page = await pdfDocument.getPage(state.pageNumber);
        if (!state.active || generation !== state.generation) {
            return;
        }

        state.page = page;
        const baseViewport = page.getViewport({ scale: 1 });
        state.content.style.aspectRatio = `${baseViewport.width} / ${baseViewport.height}`;

        const cssScale = state.content.clientWidth / baseViewport.width;
        const viewport = page.getViewport({ scale: cssScale });
        const maxCanvasPixels = 8_000_000;
        const deviceScale = window.devicePixelRatio || 1;
        const outputScale = Math.min(
            deviceScale,
            Math.sqrt(maxCanvasPixels / (viewport.width * viewport.height))
        );

        state.canvas.width = Math.ceil(viewport.width * outputScale);
        state.canvas.height = Math.ceil(viewport.height * outputScale);

        const context = state.canvas.getContext('2d', { alpha: false });
        if (!context) {
            throw new Error('Rendering context is unavailable.');
        }

        state.renderTask = page.render({
            canvasContext: context,
            viewport,
            transform: [outputScale, 0, 0, outputScale, 0, 0],
            background: '#fff'
        });
        await state.renderTask.promise;

        if (state.active && generation === state.generation) {
            drawWatermark(context, state.canvas.width, state.canvas.height);
            state.rendered = true;
            state.sheet.classList.add('is-rendered');
        }
    } catch (error) {
        showPageError(error, state);
    } finally {
        state.renderTask = null;
        state.rendering = false;
        if (state.active && !state.rendered && generation !== state.generation) {
            renderPage(state);
        }
    }
}

function createPage(pageNumber, totalPages) {
    const sheet = document.createElement('article');
    sheet.className = 'portfolio-sheet';
    sheet.dataset.pageNumber = String(pageNumber);
    sheet.setAttribute('aria-label', `${translations[language].pageLabel} ${pageNumber}`);

    const label = document.createElement('p');
    label.className = 'sheet-label';
    label.dataset.pageNumber = String(pageNumber);
    label.textContent = `${translations[language].pageLabel} ${pageNumber} / ${totalPages}`;

    const content = document.createElement('div');
    content.className = 'sheet-content';

    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', `${translations[language].pageLabel} ${pageNumber}`);

    content.append(canvas);
    sheet.append(label, content);

    const state = {
        pageNumber,
        sheet,
        content,
        canvas,
        active: false,
        rendered: false,
        rendering: false,
        renderTask: null,
        page: null,
        generation: 0
    };

    pageStates.set(pageNumber, state);
    portfolioPages.append(sheet);
}

async function loadDocument() {
    try {
        const pdfjs = await import(pdfjsUrl);
        pdfjs.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

        const loadingTask = pdfjs.getDocument({
            url: pdfUrl,
            disableAutoFetch: true,
            disableStream: true,
            rangeChunkSize: 262144
        });
        pdfDocument = await loadingTask.promise;

        pageObserver = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                const state = pageStates.get(Number(entry.target.dataset.pageNumber));
                if (!state) {
                    return;
                }

                state.active = entry.isIntersecting;
                if (state.active) {
                    renderPage(state);
                } else if (state.rendered || state.rendering) {
                    releasePage(state);
                    state.sheet.classList.remove('is-rendered');
                }
            });
        }, {
            rootMargin: '300px 0px',
            threshold: 0
        });

        portfolioPages.replaceChildren();
        for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
            createPage(pageNumber, pdfDocument.numPages);
        }

        document.querySelector('#reader-status').hidden = true;
        document.querySelector('.reader-hint[data-i18n="hint"]').hidden = false;
        document.querySelector('.portfolio-footer').hidden = false;
        portfolioPages.hidden = false;
        pageStates.forEach((state) => pageObserver.observe(state.sheet));
    } catch (error) {
        console.error('Unable to open the document preview:', error);
        pageObserver?.disconnect();
        pageStates.clear();
        portfolioPages.replaceChildren();
        portfolioPages.hidden = true;
        pdfDocument?.destroy();
        pdfDocument = undefined;
        document.querySelector('#reader-status').hidden = true;
        errorMessage.textContent = translations[language].loadError;
        errorMessage.hidden = false;
    }
}

loadDocument();

let resizeTimer;
window.addEventListener('resize', () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
        pageStates.forEach((state) => {
            if (!state.active || !state.rendered) {
                return;
            }

            releasePage(state);
            state.sheet.classList.remove('is-rendered');
            renderPage(state);
        });
    }, 180);
});
