# PF1e Dynamic Light

Módulo para Foundry VTT (v12–v13) e o sistema Pathfinder 1e (v11+) que automatiza luz e visão.

## Recursos
- **Magias**: Light, Daylight, Continual Flame, Produce Flame, Dancing Lights, Darkness, Deeper Darkness, Darkvision (e Greater), See Invisibility e True Seeing aplicam o efeito automaticamente.
  - No alvo marcado ou no conjurador; ou em um ponto do mapa.
  - Magias com template (ex.: Darkness) criam a luz no centro do template posicionado.
  - Dancing Lights: clique até 4 pontos no mapa (a até 10 ft uns dos outros).
  - Duração pelo nível de conjurador e pelo tempo de jogo; dispensa a qualquer momento pela lâmpada na ficha.
- **Itens de luz**: vela, tocha, lamparina, lanternas (coberta e de foco), bastão do sol, tocha perpétua. Ícone de fogo na ficha para acender/apagar.
- Raios conforme a tabela *Light Sources and Illumination* do PF1e; cada fonte tem animação própria.
- HUD do token lista e remove os efeitos ativos.

## Instalação
Manifest URL:
```
https://raw.githubusercontent.com/edifla/pf1-dynamic-light/main/module.json
```
Ou extraia o zip em `Data/modules/pf1-dynamic-light`.

## Adicionar magias/itens
Edite `scripts/data.js`.
