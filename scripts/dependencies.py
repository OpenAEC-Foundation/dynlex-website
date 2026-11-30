"""Resolve the website's locked, content-addressed dependency packages."""
import json
from pathlib import Path
import tempfile
from source_package import SourcePackage

ROOT = Path(__file__).resolve().parents[1]


def dependency(name):
    lock = json.loads((ROOT / 'site/project.json').read_text())['dependencies'][name]
    package = SourcePackage(ROOT / 'site' / lock['archive'])
    if package.manifest['package'] != name or package.manifest['contentHash'] != lock['contentHash']:
        raise ValueError(f'The {name} package does not match the dependency lock')
    return package


def site_sources():
    sources = {path.relative_to(ROOT).as_posix(): path.read_text()
               for path in (ROOT / 'site').rglob('*.dl')}
    for name in ('dynlex-ui', 'dynlex-ide'):
        sources.update(dependency(name).source_files(f'site/packages/{name}'))
    return sources


def runnable_sources():
    """Source files at the public SDK root used by standalone browser programs."""
    sources = dependency('dynlex-ui').source_files('packages/dynlex-ui')
    sources.update({name: data for name, data in dependency('dynlex-ide').source_files('packages/dynlex-ide').items()
                    if name.startswith('packages/dynlex-ide/editor/')})
    site = ROOT / 'site'
    sources.update({p.relative_to(ROOT).as_posix(): p.read_text() for p in (site / 'language').glob('*.dl')})
    sources.update({p.relative_to(site).as_posix(): p.read_text() for p in (site / 'snippets').rglob('*.dl')})
    return sources


def unpack(name):
    package = dependency(name)
    directory = ROOT / '.cache/packages' / name / package.manifest['contentHash']
    if not directory.exists():
        directory.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=directory.parent) as temporary:
            stage = Path(temporary) / 'package'
            package.extract(stage)
            stage.rename(directory)
    return directory


if __name__ == '__main__':
    print(unpack('dynlex-web'))
