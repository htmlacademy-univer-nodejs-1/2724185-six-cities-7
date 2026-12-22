import {createWriteStream} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

type LineFactory = () => string;

export class TsvFileWriter {
  constructor(private readonly filepath: string) {}

  public async write(lineCount: number, createLine: LineFactory): Promise<void> {
    await mkdir(dirname(this.filepath), {recursive: true});

    function* lines(): Generator<string> {
      for (let index = 0; index < lineCount; index++) {
        yield `${createLine()}\n`;
      }
    }
    await pipeline(Readable.from(lines()), createWriteStream(this.filepath, {encoding: 'utf-8'}));
  }
}
