import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Row, due } from './activity-queue';
import { actions, deadline, technicianQueue } from './technician-queue';
import { scopeLabel, workTypeLabel } from './work-type-labels';

type Block = 'running' | 'overdue' | 'today' | 'upcoming' | 'waiting' | 'done';
const TITLES: Record<Block, string> = {
  running: 'En ejecución',
  overdue: 'Vencidas',
  today: 'Hoy',
  upcoming: 'Próximas',
  waiting: 'En espera de autorización',
  done: 'Cumplidas',
};
const DONE_PAGE = 30;

@Component({
  selector: 'app-technician-board',
  imports: [NgTemplateOutlet],
  templateUrl: './technician-board.html',
  styleUrl: './technician-board.scss',
})
export class TechnicianBoard {
  readonly rows = input.required<Row[]>();
  readonly busy = input('');
  readonly details = output<Row>();
  readonly run = output<Row>();
  readonly finish = output<Row>();

  readonly label = workTypeLabel;
  readonly scope = scopeLabel;
  readonly due = due;
  private readonly dateTime = new Intl.DateTimeFormat('es-CO', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  moment(value: string) {
    return this.dateTime.format(new Date(value));
  }
  readonly actions = actions;
  readonly deadline = deadline;
  private readonly historyChip = viewChild<ElementRef<HTMLButtonElement>>('history');
  readonly chips: Block[] = ['overdue', 'today', 'upcoming'];
  readonly titles = TITLES;

  readonly chosen = signal<Block | ''>('');
  readonly limit = signal(DONE_PAGE);
  /** La pantalla queda abierta en el celular: la hora se renueva cada minuto y al volver a ella. */
  readonly clock = signal(new Date());
  readonly queue = computed(() => technicianQueue(this.rows(), this.clock()));

  /** La tarea actual va en su propia tarjeta, salvo al mirar un solo bloque. */
  readonly now = computed(() => (this.chosen() ? null : this.queue().current));
  readonly blocks = computed(() => {
    const chosen = this.chosen();
    const keys: Block[] = chosen
      ? [chosen]
      : ['running', 'overdue', 'today', 'upcoming', 'waiting'];
    const current = this.now();
    return keys
      .map((key) => ({
        key,
        title: TITLES[key],
        rows: this.queue()[key].filter((x) => x !== current),
      }))
      .filter((b) => b.rows.length);
  });
  readonly nothingOpen = computed(() => !this.queue().current && !this.queue().waiting.length);

  constructor() {
    const tick = () => this.clock.set(new Date());
    const timer = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    });
  }

  /** El botón que lo invoca desaparece: el foco pasa al filtro de cumplidas. */
  showDone() {
    this.toggle('done');
    this.historyChip()?.nativeElement.focus();
  }
  toggle(block: Block) {
    this.chosen.update((current) => (current === block ? '' : block));
    this.limit.set(DONE_PAGE);
  }
  showMore() {
    this.limit.update((n) => n + DONE_PAGE);
  }
  priority(x: Row) {
    return ['Alta', 'Crítica'].includes(x.prioridad) ? x.prioridad : '';
  }
}
