import { mergeStudio as mergeWorkerStudio } from '../push-worker/src/index.js';
import {
  mergeMonthlyGoals,
  newMonthlyGoalItem,
  prepareMonthlyGoals,
  removeMonthlyGoalItem,
} from '../src/monthlyGoals.ts';
import { mergeBanks } from '../src/bank.ts';

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

// 1. Payment roundtrip & concurrent student edit survival in KV mergeStudio
{
  const payments = [{ pack: 0, paid: true, paidAt: '2026-12-10', paidSessionId: 'sess-1', updatedAt: '2026-12-10T10:00:00.000Z' }];
  const kvCurrent = {
    version: 10,
    students: [
      {
        id: 's1',
        name: '홍길동',
        paid: true,
        payments,
        sessions: [
          {
            id: 'sess-1',
            note: '기존 수업 내용',
            noteUpdatedAt: '2026-12-10T10:00:00.000Z',
            studentNote: '',
            updatedAt: '2026-12-10T10:00:00.000Z',
          },
        ],
      },
    ],
    banks: [{ id: 'b1', bankName: '카카오뱅크', accountNumber: '3333-01-1234567', accountHolder: '강사' }],
    bank: { id: 'b1', bankName: '카카오뱅크', accountNumber: '3333-01-1234567', accountHolder: '강사' },
  };

  // Student device with stale payments: [] and empty banks: [] bumps version to 11 while updating studentNote
  const studentIncoming = {
    version: 11,
    students: [
      {
        id: 's1',
        name: '홍길동',
        paid: false,
        payments: [],
        sessions: [
          {
            id: 'sess-1',
            note: '',
            studentNote: '집에서 연습 완료',
            studentNoteUpdatedAt: '2026-12-11T09:00:00.000Z',
            updatedAt: '2026-12-11T09:00:00.000Z',
          },
        ],
      },
    ],
    banks: [],
    bank: { id: '', bankName: '', accountNumber: '', accountHolder: '' },
  };

  const merged = mergeWorkerStudio(kvCurrent, studentIncoming);
  assert(merged.students[0].payments.length === 1 && merged.students[0].payments[0].paid === true, 'payments must survive student edit');
  assert(merged.students[0].payments[0].paidAt === '2026-12-10', 'paidAt must survive student edit');
  assert(merged.students[0].sessions[0].note === '기존 수업 내용', 'instructor note must survive student edit');
  assert(merged.students[0].sessions[0].studentNote === '집에서 연습 완료', 'student note must be applied');
  assert(merged.banks.length === 1 && merged.banks[0].bankName === '카카오뱅크', 'bank must not be wiped by empty banks: []');
}

// 2. Monthly goals deletion tombstone (deletedAt) blocks resurrection
{
  const g1 = { ...newMonthlyGoalItem('스케일 연습', '2026-12'), id: 'g1', updatedAt: '2026-12-01T10:00:00.000Z' };
  const g2 = { ...newMonthlyGoalItem('아르페지오', '2026-12'), id: 'g2', updatedAt: '2026-12-01T10:00:00.000Z' };
  const storeA = { '2026-12': [g1, g2] };
  const storeB = removeMonthlyGoalItem(storeA, '2026-12', 'g1');

  // Even if stale storeA merges after storeB, g1 stays deleted
  const mergedClient = mergeMonthlyGoals(storeB, storeA, true);
  const prepared = prepareMonthlyGoals(mergedClient, '2026-12');
  assert(prepared.monthItems.length === 1 && prepared.monthItems[0].id === 'g2', 'deleted monthly goal must not resurrect in client merge');

  const mergedWorker = mergeWorkerStudio(
    { version: 5, students: [{ id: 's1', monthlyGoals: storeA, sessions: [] }] },
    { version: 6, students: [{ id: 's1', monthlyGoals: storeB, sessions: [] }] }
  );
  const preparedWorker = prepareMonthlyGoals(mergedWorker.students[0].monthlyGoals, '2026-12');
  assert(preparedWorker.monthItems.length === 1 && preparedWorker.monthItems[0].id === 'g2', 'deleted monthly goal must not resurrect in worker merge');
}

// 3. Lesson note deletion tombstone (noteDeletedAt) blocks resurrection
{
  const kvCurrent = {
    version: 5,
    students: [
      {
        id: 's1',
        sessions: [
          {
            id: 'sess-1',
            note: '지울 메모',
            noteUpdatedAt: '2026-12-10T10:00:00.000Z',
            updatedAt: '2026-12-10T10:00:00.000Z',
          },
        ],
      },
    ],
  };
  const incomingDelete = {
    version: 6,
    students: [
      {
        id: 's1',
        sessions: [
          {
            id: 'sess-1',
            note: '',
            noteUpdatedAt: '2026-12-11T10:00:00.000Z',
            noteDeletedAt: '2026-12-11T10:00:00.000Z',
            updatedAt: '2026-12-11T10:00:00.000Z',
          },
        ],
      },
    ],
  };
  const merged = mergeWorkerStudio(kvCurrent, incomingDelete);
  assert(merged.students[0].sessions[0].note === '', 'deleted lesson note must stay empty');
  assert(Boolean(merged.students[0].sessions[0].noteDeletedAt), 'noteDeletedAt tombstone must be preserved');

  // Re-merging stale snapshot must not resurrect the deleted note
  const mergedAgain = mergeWorkerStudio(merged, kvCurrent);
  assert(mergedAgain.students[0].sessions[0].note === '', 'stale snapshot must not resurrect deleted lesson note');
}

// 4. OpenSlots removal tombstone blocks resurrection
{
  const kvCurrent = {
    version: 5,
    openSlots: [{ id: 'slot-1', date: '2026-12-20', startTime: '14:00', endTime: '15:00', note: '' }],
    removedOpenSlots: [],
  };
  const incomingRemove = {
    version: 6,
    openSlots: [],
    removedOpenSlots: ['slot-1'],
  };
  const merged = mergeWorkerStudio(kvCurrent, incomingRemove);
  assert(merged.openSlots.length === 0, 'removed openSlot must stay removed');
  assert(merged.removedOpenSlots.includes('slot-1'), 'removedOpenSlots must retain tombstone');
}

// 5. Client mergeBanks respects banksUpdatedAt and ignores empty un-timestamped banks
{
  const savedBank = { id: 'b1', bankName: '신한', accountNumber: '110-123', accountHolder: '강사' };
  const kept = mergeBanks({ banks: [] }, { banks: [savedBank], bank: savedBank });
  assert(kept.banks.length === 1 && kept.banks[0].bankName === '신한', 'empty banks without timestamp must not wipe saved banks');

  const intentionallyCleared = mergeBanks(
    { banks: [], banksUpdatedAt: '2026-12-12T00:00:00.000Z' },
    { banks: [savedBank], bank: savedBank, banksUpdatedAt: '2026-12-11T00:00:00.000Z' }
  );
  assert(intentionallyCleared.banks.length === 0, 'newer banksUpdatedAt must allow intentional clear');
}

// 6. Worker mergeStudio preserves instructor and student accounts (keyed by uid, not id)
{
  const kvCurrent = {
    version: 10,
    accounts: [
      { uid: 'inst-1', name: '서연', role: 'instructor', password: '', passwordHash: 'abc123' },
      { uid: 'stu-1', name: '홍길동', role: 'student', studentId: 's1', password: 'CODE1' },
    ],
    students: [{ id: 's1', name: '홍길동', sessions: [] }],
  };
  const incomingEmptyAccounts = {
    version: 11,
    accounts: [],
    students: [{ id: 's1', name: '홍길동', sessions: [] }],
  };
  const merged = mergeWorkerStudio(kvCurrent, incomingEmptyAccounts);
  assert(merged.accounts.length === 2, 'worker mergeStudio must preserve accounts without .id');
  assert(merged.accounts[0].role === 'instructor' && merged.accounts[0].passwordHash === 'abc123', 'instructor account and passwordHash must survive');
}

console.log('ok kv sync roundtrip & tombstone tests');
