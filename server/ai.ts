import { GoogleGenAI } from '@google/genai';
import type { Note, NoteColor, OrganizeResponse, TagRule } from '../src/types.ts';
import { isValidNoteColor, normalizeTagSlug, sanitizeTags } from '../src/types.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY não configurada no servidor.');
  }
  return new GoogleGenAI({ apiKey });
}

const VALID_COLORS: NoteColor[] = [
  'default',
  'butter',
  'sage',
  'sky',
  'blush',
  'lavender',
  'sand',
];

export async function organizeNotesWithAI(
  notes: Note[],
  tagRules: TagRule[],
  customInstruction?: string
): Promise<OrganizeResponse> {
  const ai = getAiClient();
  const activeNotes = notes.filter((n) => !n.trashed && !n.archived).slice(0, 60);

  if (activeNotes.length === 0) {
    return {
      summary: 'Nenhuma nota ativa para organizar.',
      proposals: [],
      newTagRules: [],
    };
  }

  const compactNotes = activeNotes.map((n) => ({
    id: n.id,
    title: n.title,
    content: n.isChecklist
      ? n.checklist.map((i) => `${i.done ? '[x]' : '[ ]'} ${i.text}`).join('\n')
      : n.content.slice(0, 1200),
    tags: n.tags,
    color: n.color,
    pinned: n.pinned,
  }));

  const compactRules = tagRules.map((r) => ({
    name: r.name,
    description: r.description,
    keywords: r.keywords || [],
    autoColor: r.autoColor,
    autoPin: r.autoPin,
  }));

  const prompt = [
    'Você é o motor de organização automática do MyKeep (um app de notas no estilo Google Keep integrado ao Claude e Antigravity).',
    'Analise as notas ativas do usuário e as regras de tags cadastradas.',
    'Objetivos:',
    '1. Atribuir tags claras e consistentes em português (slugs minúsculos sem acentos, ex: "trabalho", "pessoal", "ideias", "urgente", "projetos", "compras", "estudos").',
    '2. Reutilizar as tags existentes sempre que fizer sentido; propor novas regras em newTagRules apenas se um tema recorrente não tiver regra.',
    '3. Aplicar automaticamente a cor (autoColor) e fixação (autoPin) da regra de tag mais prioritária para cada nota.',
    '4. Sugerir um título curto e claro apenas se a nota estiver sem título.',
    '5. Retornar em "proposals" APENAS notas que realmente precisam de alguma melhoria (nova tag, normalização, cor ou fixação).',
    customInstruction ? `Instrução extra do usuário: ${customInstruction.slice(0, 400)}` : '',
    `Regras de tags atuais: ${JSON.stringify(compactRules)}`,
    `Notas ativas: ${JSON.stringify(compactNotes)}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: prompt,
    system_instruction:
      'Responda estritamente em JSON válido seguindo o schema fornecido. Todos os resumos e justificativas devem estar em português do Brasil claro e conciso.',
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: {
            type: 'string',
            description: 'Resumo curto em português do que foi organizado.',
          },
          proposals: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                noteId: { type: 'string' },
                suggestedTitle: { type: 'string' },
                finalTags: {
                  type: 'array',
                  items: { type: 'string' },
                },
                suggestedColor: {
                  type: 'string',
                  enum: VALID_COLORS,
                },
                suggestedPinned: { type: 'boolean' },
                reason: { type: 'string' },
              },
              required: ['noteId', 'finalTags', 'suggestedColor', 'suggestedPinned', 'reason'],
            },
          },
          newTagRules: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                description: { type: 'string' },
                autoColor: { type: 'string', enum: VALID_COLORS },
                autoPin: { type: 'boolean' },
              },
              required: ['name', 'description', 'autoColor', 'autoPin'],
            },
          },
        },
        required: ['summary', 'proposals', 'newTagRules'],
      },
    },
    store: false,
  });

  const rawText = interaction.output_text?.trim() || '{}';
  const parsed = JSON.parse(rawText) as {
    summary?: string;
    proposals?: Array<{
      noteId?: string;
      suggestedTitle?: string;
      finalTags?: string[];
      suggestedColor?: string;
      suggestedPinned?: boolean;
      reason?: string;
    }>;
    newTagRules?: Array<{
      name?: string;
      description?: string;
      autoColor?: string;
      autoPin?: boolean;
    }>;
  };

  const noteMap = new Map(activeNotes.map((n) => [n.id, n]));
  const proposals: OrganizeResponse['proposals'] = [];

  for (const item of parsed.proposals ?? []) {
    if (!item.noteId) continue;
    const orig = noteMap.get(item.noteId);
    if (!orig) continue;

    const finalTags = sanitizeTags(Array.isArray(item.finalTags) ? item.finalTags : orig.tags);
    const addedTags = finalTags.filter((t) => !orig.tags.includes(t));
    const suggestedColor: NoteColor = isValidNoteColor(item.suggestedColor)
      ? item.suggestedColor
      : orig.color;
    const suggestedPinned =
      typeof item.suggestedPinned === 'boolean' ? item.suggestedPinned : orig.pinned;
    const suggestedTitle =
      item.suggestedTitle && item.suggestedTitle.trim() && !orig.title.trim()
        ? item.suggestedTitle.trim().slice(0, 200)
        : undefined;

    const hasChange =
      Boolean(suggestedTitle) ||
      suggestedColor !== orig.color ||
      suggestedPinned !== orig.pinned ||
      finalTags.join(',') !== orig.tags.join(',');

    if (!hasChange) continue;

    proposals.push({
      noteId: orig.id,
      originalTitle: orig.title || 'Nota sem título',
      suggestedTitle,
      addedTags,
      finalTags,
      suggestedColor,
      suggestedPinned,
      reason: (item.reason || 'Organizado automaticamente com base nas tags.').slice(0, 220),
    });
  }

  const existingNames = new Set(tagRules.map((r) => r.name));
  const newTagRules: OrganizeResponse['newTagRules'] = [];
  for (const rule of parsed.newTagRules ?? []) {
    const slug = normalizeTagSlug(rule.name || '');
    if (!slug || existingNames.has(slug)) continue;
    existingNames.add(slug);
    newTagRules.push({
      name: slug,
      description: (rule.description || `Notas relacionadas a #${slug}`).slice(0, 240),
      autoColor: isValidNoteColor(rule.autoColor) ? rule.autoColor : 'default',
      autoPin: Boolean(rule.autoPin),
    });
  }

  return {
    summary:
      parsed.summary?.trim() ||
      (proposals.length > 0
        ? `${proposals.length} nota(s) prontas para organização automática por tags.`
        : 'Suas notas já estão bem organizadas pelas tags atuais.'),
    proposals,
    newTagRules,
  };
}

export async function suggestTagsForSingleNote(
  title: string,
  content: string,
  existingTags: string[],
  tagRules: TagRule[]
): Promise<{ tags: string[]; color: NoteColor; pinned: boolean; reason: string }> {
  const ai = getAiClient();
  const prompt = [
    'Sugira de 1 a 4 tags em português (slugs minúsculos sem acentos), a cor ideal e se a nota deve ser fixada.',
    `Regras existentes: ${JSON.stringify(
      tagRules.map((r) => ({
        name: r.name,
        description: r.description,
        autoColor: r.autoColor,
        autoPin: r.autoPin,
      }))
    )}`,
    `Título: ${title.slice(0, 200)}`,
    `Conteúdo: ${content.slice(0, 2500)}`,
    `Tags atuais: ${JSON.stringify(existingTags)}`,
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          tags: { type: 'array', items: { type: 'string' } },
          color: { type: 'string', enum: VALID_COLORS },
          pinned: { type: 'boolean' },
          reason: { type: 'string' },
        },
        required: ['tags', 'color', 'pinned', 'reason'],
      },
    },
    store: false,
  });

  const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
    tags?: string[];
    color?: string;
    pinned?: boolean;
    reason?: string;
  };

  return {
    tags: sanitizeTags([...existingTags, ...(parsed.tags ?? [])]),
    color: isValidNoteColor(parsed.color) ? parsed.color : 'default',
    pinned: Boolean(parsed.pinned),
    reason: (parsed.reason || 'Tags sugeridas automaticamente.').slice(0, 200),
  };
}
