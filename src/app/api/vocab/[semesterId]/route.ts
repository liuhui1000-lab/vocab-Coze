import { NextResponse } from 'next/server';
import { getDB, getVocabWords } from '@/lib/db-helpers';
import { serializeVocabRow } from '@/lib/vocab-schema';


export async function GET(
  request: Request,
  { params }: { params: Promise<{ semesterId: string }> }
) {
  try {
    const { semesterId } = await params;
    const db = getDB();
    const words = await getVocabWords(db, parseInt(semesterId));

    // 统一序列化：collocations / word_forms / exercises 反序列化为数组，空 tier 归一 'high'
    return NextResponse.json({
      words: words.map((w) => serializeVocabRow(w as Record<string, any>)),
    });
  } catch (error) {
    console.error('Error fetching vocab words:', error);
    
    // 本地开发时的后备数据
    if (error instanceof Error && error.message.includes('not available')) {
      return NextResponse.json({ words: [] });
    }
    
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
