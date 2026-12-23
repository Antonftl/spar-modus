# Spar-Modus

Ein Mod für Claude Code in drei Stufen: Kleinkram beantwortet Haiku, normale Arbeit Sonnet, schwere Aufgaben das große Modell der Sitzung. Haiku und Sonnet werden über ihre Kurznamen angesprochen, neue Versionen kommen also automatisch zum Einsatz. Die Statuszeile zeigt nach jeder Antwort, welches Modell geantwortet hat. Ein Seitenfeld hat einen Schalter zum Ein- und Ausschalten und zeigt das zuletzt antwortende Modell.

## Installation

In einer Claude-Code-Sitzung an der Eingabe:

```
/plugin install spar-modus --marketplace Antonftl/spar-modus
```

Aus einer Shell:

```
claude plugin install spar-modus --marketplace Antonftl/spar-modus
```


## Benutzung

- `/sparmodus an` / `/sparmodus aus` schaltet den Spar-Modus um, `/sparmodus` öffnet das Seitenfeld.
- Im Seitenfeld: Knopf zum Umschalten, zuletzt antwortendes Modell mit Grund, Zähler klein/mittel/groß.
