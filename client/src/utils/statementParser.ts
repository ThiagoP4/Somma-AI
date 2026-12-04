export interface ParsedStatementItem {
    id: string;
    date: string; // YYYY-MM-DD
    title: string;
    amount: number; // sempre positivo em BRL
    type: 'expense' | 'income';
    rawCategory?: string;
    suggestedCategoryId: number | string | '';
    selected: boolean;
    isPossibleDuplicate: boolean;
}

const normalizeText = (str: string) =>
    String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

const parseFlexibleDate = (raw: string): string | null => {
    const clean = String(raw || '').trim().replace(/^["']|["']$/g, '');
    if (!clean) return null;

    // YYYY-MM-DD
    const iso = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

    // DD/MM/YYYY or DD-MM-YYYY
    const br = clean.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})/);
    if (br) return `${br[3]}-${br[2]}-${br[1]}`;

    // OFX YYYYMMDD...
    const ofx = clean.match(/^(\d{4})(\d{2})(\d{2})/);
    if (ofx) return `${ofx[1]}-${ofx[2]}-${ofx[3]}`;

    return null;
};

const parseFlexibleAmount = (raw: string): number | null => {
    let clean = String(raw || '').trim().replace(/^["']|["']$/g, '');
    if (!clean) return null;
    clean = clean.replace(/R\$/gi, '').replace(/\s+/g, '');

    // Formato brasileiro: 1.234,56 ou -123,45
    if (clean.includes(',') && (!clean.includes('.') || clean.lastIndexOf(',') > clean.lastIndexOf('.'))) {
        clean = clean.replace(/\./g, '').replace(',', '.');
    } else {
        clean = clean.replace(/,/g, '');
    }

    const num = parseFloat(clean);
    return Number.isFinite(num) ? Math.round(num * 100) / 100 : null;
};

const splitCsvLine = (line: string, delimiter: string): string[] => {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
                current += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (ch === delimiter && !inQuotes) {
            result.push(current.trim());
            current = '';
        } else {
            current += ch;
        }
    }
    result.push(current.trim());
    return result;
};

const KEYWORD_CATEGORY_RULES: Array<{ keywords: string[]; categoryHints: string[] }> = [
    {
        keywords: ['uber', '99pop', '99app', '99 ', 'posto', 'combustivel', 'shell', 'ipiranga', 'estacionamento', 'pedagio', 'passagem'],
        categoryHints: ['transporte', 'mobilidade', 'carro']
    },
    {
        keywords: ['ifood', 'rappi', 'supermercado', 'mercado', 'atacadao', 'assai', 'carrefour', 'padaria', 'restaurante', 'lanchonete', 'burger', 'pizza', 'cafe', 'acai', 'hortifruti', 'perim'],
        categoryHints: ['alimentacao', 'mercado', 'restaurante', 'comida', 'lazer']
    },
    {
        keywords: ['monitor', 'teclado', 'mouse', 'notebook', 'macbook', 'dell', 'kabum', 'pichau', 'terabyte', 'samsung', 'iphone'],
        categoryHints: ['eletronico', 'equipamento', 'tecnologia', 'compras', 'outros']
    },
    {
        keywords: ['netflix', 'spotify', 'youtube', 'claude', 'openai', 'chatgpt', 'vercel', 'github', 'apple.com', 'google one', 'amazon prime', 'disney', 'hbo', 'max', 'icloud'],
        categoryHints: ['assinatura', 'saas', 'streaming', 'software']
    },
    {
        keywords: ['farmacia', 'drogaria', 'drogasil', 'pacheco', 'raia', 'unimed', 'clinica', 'hospital', 'laboratorio', 'dentista', 'academia', 'smartfit', 'wellhub'],
        categoryHints: ['saude', 'farmacia', 'bem-estar']
    },
    {
        keywords: ['aluguel', 'condominio', 'energia', 'edp', 'enel', 'agua', 'cesan', 'sabesp', 'internet', 'vivo', 'claro', 'tim'],
        categoryHints: ['moradia', 'casa', 'contas']
    },
    {
        keywords: ['cinema', 'ingresso', 'bar ', 'pub', 'show', 'viagem', 'hotel', 'airbnb', 'steam', 'playstation'],
        categoryHints: ['lazer', 'entretenimento', 'viagem']
    },
    {
        keywords: ['salario', 'pagamento salario', 'folha', 'pix recebido', 'transferencia recebida', 'rendimento', 'dividendo', 'provento'],
        categoryHints: ['salario', 'provento', 'rendimento', 'freelance', 'entrada']
    }
];

export function matchCategoryForStatement(
    title: string,
    rawCategory: string | undefined,
    type: 'expense' | 'income',
    categories: Array<{ idCategory: number | string; description: string; type: string }>
): number | string | '' {
    const targetType = type === 'income' ? 'receita' : 'despesa';
    const filtered = categories.filter((c) => c.type === targetType);
    if (filtered.length === 0) return '';

    const haystack = normalizeText(`${title} ${rawCategory || ''}`);

    // 1. Match direto pelo nome da categoria do banco ou do usuário
    for (const cat of filtered) {
        const catNorm = normalizeText(cat.description);
        if (catNorm && rawCategory && normalizeText(rawCategory).includes(catNorm)) {
            return cat.idCategory;
        }
    }

    // 2. Match por palavras-chave brasileiras
    for (const rule of KEYWORD_CATEGORY_RULES) {
        if (rule.keywords.some((kw) => haystack.includes(kw))) {
            const matched = filtered.find((cat) => {
                const catNorm = normalizeText(cat.description);
                return rule.categoryHints.some((hint) => catNorm.includes(hint));
            });
            if (matched) return matched.idCategory;
        }
    }

    // 3. Fallback: categoria "Outros" se existir
    const fallback = filtered.find((c) => /outro/i.test(c.description));
    return fallback ? fallback.idCategory : filtered[0]!.idCategory;
}

const isIgnoredStatementLine = (title: string): boolean => {
    const norm = normalizeText(title);
    return (
        norm.includes('pagamento recebido') ||
        norm.includes('pagamento de fatura') ||
        norm.includes('pagamento fatura') ||
        norm === 'pagamento'
    );
};

export function parseOfxStatement(
    content: string,
    categories: Array<{ idCategory: number | string; description: string; type: string }>
): ParsedStatementItem[] {
    const blocks = content.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi) || [];
    const items: ParsedStatementItem[] = [];

    const extractTag = (block: string, tag: string) => {
        const m = block.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i'));
        return m ? m[1]!.trim() : '';
    };

    blocks.forEach((block, idx) => {
        const rawDate = extractTag(block, 'DTPOSTED');
        const rawAmt = extractTag(block, 'TRNAMT');
        const memo = extractTag(block, 'MEMO') || extractTag(block, 'NAME') || 'Lançamento';

        const parsedDate = parseFlexibleDate(rawDate);
        const parsedAmt = parseFlexibleAmount(rawAmt);
        if (!parsedDate || parsedAmt === null || Math.abs(parsedAmt) < 0.01) return;
        if (isIgnoredStatementLine(memo)) return;

        // Em OFX bancário: negativo = débito/compra; positivo = crédito/entrada
        const type: 'expense' | 'income' = parsedAmt < 0 ? 'expense' : 'income';
        const amount = Math.abs(parsedAmt);

        items.push({
            id: `ofx-${idx}-${parsedDate}-${amount}`,
            date: parsedDate,
            title: memo,
            amount,
            type,
            suggestedCategoryId: matchCategoryForStatement(memo, undefined, type, categories),
            selected: true,
            isPossibleDuplicate: false
        });
    });

    return items;
}

export function parseCsvStatement(
    content: string,
    categories: Array<{ idCategory: number | string; description: string; type: string }>
): ParsedStatementItem[] {
    const lines = content
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

    if (lines.length < 2) return [];

    // Detecta delimitador (',' ou ';')
    const headerLine = lines[0]!;
    const delimiter = (headerLine.match(/;/g)?.length || 0) > (headerLine.match(/,/g)?.length || 0) ? ';' : ',';
    const headers = splitCsvLine(headerLine, delimiter).map(normalizeText);

    const dateIdx = headers.findIndex((h) => h.includes('data') || h.includes('date'));
    const titleIdx = headers.findIndex(
        (h) => h.includes('title') || h.includes('descr') || h.includes('estabelecimento') || h.includes('lancamento') || h.includes('historico') || h.includes('nome')
    );
    const amountIdx = headers.findIndex((h) => h.includes('amount') || h.includes('valor') || h.includes('preco'));
    const catIdx = headers.findIndex((h) => h.includes('categ'));

    // Fallback para CSV sem cabeçalho conhecido (ex: date,title,amount)
    const effectiveDateIdx = dateIdx >= 0 ? dateIdx : 0;
    const effectiveTitleIdx = titleIdx >= 0 ? titleIdx : headers.length >= 4 ? 2 : 1;
    const effectiveAmountIdx = amountIdx >= 0 ? amountIdx : headers.length - 1;
    const startRow = dateIdx >= 0 || titleIdx >= 0 || amountIdx >= 0 ? 1 : 0;

    // Detecta convenção de sinal: na fatura do Nubank (date,title,amount), compras são POSITIVAS!
    const isCardInvoiceCsv =
        headers.includes('title') && headers.includes('amount') && !headers.some((h) => h.includes('saldo'));

    const items: ParsedStatementItem[] = [];

    for (let i = startRow; i < lines.length; i++) {
        const cols = splitCsvLine(lines[i]!, delimiter);
        const parsedDate = parseFlexibleDate(cols[effectiveDateIdx] || '');
        const title = (cols[effectiveTitleIdx] || '').replace(/^["']|["']$/g, '').trim();
        const rawAmt = parseFlexibleAmount(cols[effectiveAmountIdx] || '');
        const rawCategory = catIdx >= 0 ? cols[catIdx] : undefined;

        if (!parsedDate || !title || rawAmt === null || Math.abs(rawAmt) < 0.01) continue;
        if (isIgnoredStatementLine(title)) continue;

        let type: 'expense' | 'income' = 'expense';
        if (isCardInvoiceCsv) {
            // Na fatura do cartão: positivo = compra, negativo = estorno/pagamento (ignora negativos)
            if (rawAmt < 0) continue;
            type = 'expense';
        } else {
            type = rawAmt < 0 ? 'expense' : 'income';
        }

        const amount = Math.abs(rawAmt);
        items.push({
            id: `csv-${i}-${parsedDate}-${amount}`,
            date: parsedDate,
            title,
            amount,
            type,
            rawCategory,
            suggestedCategoryId: matchCategoryForStatement(title, rawCategory, type, categories),
            selected: true,
            isPossibleDuplicate: false
        });
    }

    return items;
}
