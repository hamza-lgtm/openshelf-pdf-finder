import { SourceDescriptor } from '../../shared/types';
import { BookSource } from './BookSource';

export class SourceRegistry {
  private readonly sources = new Map<string, BookSource>();

  register(source: BookSource): void {
    this.sources.set(source.descriptor.id, source);
  }

  unregister(id: string): boolean {
    return this.sources.delete(id);
  }

  get(id: string): BookSource | undefined {
    return this.sources.get(id);
  }

  getAll(): BookSource[] {
    return Array.from(this.sources.values());
  }

  getDescriptors(): SourceDescriptor[] {
    return this.getAll().map((s) => s.descriptor);
  }

  getEnabled(enabledIds?: string[]): BookSource[] {
    if (!enabledIds) {
      return this.getAll().filter((s) => s.descriptor.defaultEnabled);
    }
    const allowed = new Set(enabledIds);
    return this.getAll().filter((s) => allowed.has(s.descriptor.id));
  }
}
