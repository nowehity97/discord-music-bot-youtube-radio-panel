const {
  ChannelType,
  GuildMember,
  SlashCommandBuilder
} = require('discord.js');

const commandBuilders = [
  new SlashCommandBuilder()
    .setName('play')
    .setDescription('Odtwarza utwór z YouTube na podstawie linku albo frazy.')
    .addStringOption((option) =>
      option
        .setName('query')
        .setDescription('Link YouTube albo tekst do wyszukania')
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName('radio')
    .setDescription('Uruchamia radio internetowe z bezpośredniego URL strumienia.')
    .addStringOption((option) =>
      option
        .setName('url')
        .setDescription('Bezpośredni adres streamu, np. mp3/aac/opus')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('title')
        .setDescription('Opcjonalna nazwa stacji do wyświetlania')
        .setRequired(false)
    ),
  new SlashCommandBuilder().setName('skip').setDescription('Pomija aktualny utwór.'),
  new SlashCommandBuilder().setName('stop').setDescription('Zatrzymuje odtwarzanie i czyści kolejkę.'),
  new SlashCommandBuilder().setName('pause').setDescription('Pauzuje odtwarzanie.'),
  new SlashCommandBuilder().setName('resume').setDescription('Wznawia odtwarzanie.'),
  new SlashCommandBuilder().setName('queue').setDescription('Pokazuje aktualną kolejkę.'),
  new SlashCommandBuilder()
    .setName('volume')
    .setDescription('Ustawia głośność odtwarzania.')
    .addIntegerOption((option) =>
      option
        .setName('value')
        .setDescription('Głośność w procentach (1-150)')
        .setRequired(true)
        .setMinValue(1)
        .setMaxValue(150)
    ),
  new SlashCommandBuilder()
    .setName('bindpanel')
    .setDescription('Ustawia domyślny kanał głosowy sterowany z panelu WWW.')
    .addChannelOption((option) =>
      option
        .setName('channel')
        .setDescription('Kanał głosowy lub Stage Channel')
        .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
        .setRequired(false)
    )
];

function serializeCommandDefinitions() {
  return commandBuilders.map((builder) => builder.toJSON());
}

async function executeCommand(interaction, context) {
  const { musicService, settingsRepository } = context;

  if (!interaction.inGuild()) {
    await interaction.reply({
      content: 'Ta komenda działa tylko na serwerze.',
      ephemeral: true
    });
    return;
  }

  try {
    switch (interaction.commandName) {
      case 'play': {
        await interaction.deferReply();
        const member = await resolveGuildMember(interaction);
        const voiceChannel = member.voice.channel;

        if (!voiceChannel) {
          await interaction.editReply('Najpierw wejdź na kanał głosowy.');
          return;
        }

        const query = interaction.options.getString('query', true);
        const result = await musicService.playTrack({
          guildId: interaction.guildId,
          voiceChannel,
          textChannel: interaction.channel,
          member,
          query,
          requestedBy: interaction.user.tag
        });

        await interaction.editReply(`✅ Dodano do kolejki: **${result.title}**`);
        return;
      }

      case 'radio': {
        await interaction.deferReply();
        const member = await resolveGuildMember(interaction);
        const voiceChannel = member.voice.channel;

        if (!voiceChannel) {
          await interaction.editReply('Najpierw wejdź na kanał głosowy.');
          return;
        }

        const url = interaction.options.getString('url', true);
        const title = interaction.options.getString('title') || 'Radio internetowe';

        const result = await musicService.playRadio({
          guildId: interaction.guildId,
          voiceChannel,
          textChannel: interaction.channel,
          member,
          url,
          title,
          requestedBy: interaction.user.tag
        });

        await interaction.editReply(`📻 Uruchomiono radio: **${result.title}**`);
        return;
      }

      case 'skip': {
        const result = await musicService.skip(interaction.guildId);
        await interaction.reply(`⏭️ Pominięto. Teraz gra: **${result.title}**`);
        return;
      }

      case 'stop': {
        await musicService.stop(interaction.guildId);
        await interaction.reply('⏹️ Odtwarzanie zatrzymane.');
        return;
      }

      case 'pause': {
        await musicService.pause(interaction.guildId);
        await interaction.reply('⏸️ Wstrzymano odtwarzanie.');
        return;
      }

      case 'resume': {
        await musicService.resume(interaction.guildId);
        await interaction.reply('▶️ Wznowiono odtwarzanie.');
        return;
      }

      case 'queue': {
        const summary = musicService.formatQueue(interaction.guildId);
        await interaction.reply({ content: summary, ephemeral: true });
        return;
      }

      case 'volume': {
        const value = interaction.options.getInteger('value', true);
        await musicService.setVolume(interaction.guildId, value);
        await interaction.reply(`🔊 Ustawiono głośność na **${value}%**.`);
        return;
      }

      case 'bindpanel': {
        const explicitChannel = interaction.options.getChannel('channel', false);
        const member = await resolveGuildMember(interaction);
        const targetChannel = explicitChannel ?? member.voice.channel;

        if (!targetChannel) {
          await interaction.reply({
            content: 'Podaj kanał albo wejdź na kanał głosowy, który mam zapamiętać dla panelu.',
            ephemeral: true
          });
          return;
        }

        await settingsRepository.setGuildPanelChannel(interaction.guildId, targetChannel.id);
        await interaction.reply({
          content: `🌐 Panel WWW będzie sterował kanałem **${targetChannel.name}**.`,
          ephemeral: true
        });
        return;
      }

      default: {
        await interaction.reply({
          content: 'Nieznana komenda.',
          ephemeral: true
        });
      }
    }
  } catch (error) {
    const message = formatError(error);

    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({ content: `❌ ${message}`, ephemeral: true }).catch(() => {});
    } else {
      await interaction.reply({ content: `❌ ${message}`, ephemeral: true }).catch(() => {});
    }
  }
}

async function resolveGuildMember(interaction) {
  if (interaction.member instanceof GuildMember) {
    return interaction.member;
  }

  return interaction.guild.members.fetch(interaction.user.id);
}

function formatError(error) {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Wystąpił nieznany błąd.';
}

module.exports = {
  commandBuilders,
  serializeCommandDefinitions,
  executeCommand
};
