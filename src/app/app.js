/* eslint-disable no-plusplus */
/* eslint-disable no-console */
const { S3Client, GetObjectCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3');

const s3Client = new S3Client({ region: process.env.region || 'us-west-2' });
const moment = require('moment');

function generateFilePath(startTime, endTime, serviceId, region) {
  const dates = [];
  const current = new Date(startTime);
  const tilldate = new Date(endTime);
  console.log(startTime, current);

  let file;
  if (current.getTime() === tilldate.getTime()) {
    file = `${current.toISOString().split('T')[0].split('-')[2]}/data-points.json`;
  } else {
    file = 'dailySLA.json';
  }

  while (current <= tilldate) {
    dates.push({
      path: `${region}/${serviceId}/${current.getFullYear()}/${
        current.toISOString().split('T')[0].split('-')[1]
      }/${file}`,
    });
    console.log(current.toISOString().split('T')[0].split('-')[2]);
    current.setMonth(current.getMonth() + 1);
    console.log(current);
  }
  return dates;
}

async function readDataFromS3Files(filePath, ismonthly = false) {
  try {
    const fetchPromises = filePath.map(async (file) => {
      console.log('>>>', file.path);
      const cmd = new GetObjectCommand({
        Bucket: process.env.Bucket || 'uptime-datapoints',
        Key: file.path,
      });

      const response = await s3Client.send(cmd);
      const fileData = await response.Body.transformToString();
      const jsonData = JSON.parse(fileData);
      console.log('readDataFromS3Files', file, jsonData);
      let key;
      if (ismonthly) {
        const match = file.path.match(/\/(\d{4})\/monthlySLA\.json/);
        // eslint-disable-next-line prefer-destructuring
        key = match[1];
      } else {
        const match = file.path.match(/\/(\d{4})\/(\d{2})\/dailySLA.json/);
        console.log('match', match[1], match[2], match);
        key = `${match[1]}-${match[2]}`;
      }

      return { [key]: jsonData };
    });

    const result = await Promise.all(fetchPromises);
    console.log('combineData', result);
    return result;
  } catch (error) {
    console.error('S3 Err', error);
    return null;
  }
}

function simplifyData(data) {
  const simplifiedData = {};

  data.forEach((entry) => {
    for (const date in entry) {
      if (entry[date]) {
        for (const day in entry[date]) {
          if (entry[date][day]) {
            const key = `${date}-${day.padStart(2, '0')}`;
            simplifiedData[key] = entry[date][day];
          }
        }
      }
    }
  });
  return simplifiedData;
}

function calculateUptime(data, startDate, endDate) {
  let total = 0;
  let count = 0;
  const simplifiedData = simplifyData(data);
  console.log(simplifiedData);
  const start = new Date(startDate);
  const end = new Date(endDate);

  for (const date in simplifiedData) {
    if (date) {
      const currentDate = new Date(date);
      if (currentDate >= start && currentDate <= end) {
        total += parseFloat(simplifiedData[date]);
        count++;
      }
    }
  }

  return count !== 0 ? (total / count).toFixed(2) : 0;
}

async function isprefixExists(prefix) {
  try {
    const command = new ListObjectsV2Command({
      Bucket: process.env.Bucket,
      Prefix: prefix,
      MaxKeys: 1,
    });
    const res = await s3Client.send(command);
    console.log('isprefixExists', res);
    return res.Contents && res.Contents.length > 0;
  } catch (error) {
    console.log('S3 prefix', error);
    return false;
  }
}

async function validateFolders(region, serviceId) {
  try {
    const regionPrefix = `${region}/`;
    const regionExists = await isprefixExists(regionPrefix);
    if (!regionExists) {
      return false;
    }
    const servicePrefix = `${region}/${serviceId}/`;
    const serviceExists = await isprefixExists(servicePrefix);
    if (!serviceExists) {
      return false;
    }

    return regionExists && serviceExists;
  } catch (error) {
    console.log('validateFolders', error);
    return false;
  }
}

function daysDiffFor90(start, end) {
  return end.diff(start, 'days') <= 90;
}

function checkDatesAndCallMonthlySla(startDate, endDate) {
  const start = new Date(startDate);
  const end = new Date(endDate);
  const now = new Date();

  // Ensure start date is the 1st day of the month and end date is the last day of the month
  const isStartFirstDay = start.getDate() === 1;
  const isEndLastDay =
    end.getDate() === new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate();
  console.log('>>', isStartFirstDay, isEndLastDay);

  // Check if dates are within the last 24 months
  const monthsDifferenceStart =
    (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
  const monthsDifferenceEnd =
    (now.getFullYear() - end.getFullYear()) * 12 + (now.getMonth() - end.getMonth());
  console.log('>>>', monthsDifferenceStart, monthsDifferenceEnd);

  if (
    isStartFirstDay &&
    isEndLastDay &&
    monthsDifferenceStart <= 24 &&
    monthsDifferenceEnd <= 24 &&
    start <= end
  ) {
    // const dateArray = getDateArray(start, end);
    // monthlySla(startDate, endDate, dateArray);
    return true;
  }

  console.log('Dates are not valid or are older than 24 months.', startDate, endDate);
  return false;
}

function getDateArray(start, end, region, serviceId) {
  const dateArray = [];
  const startDate = new Date(start);
  const endDate = new Date(end);
  for (let year = startDate.getFullYear(); year <= endDate.getFullYear(); year++) {
    console.log('=>', year);
    dateArray.push({ path: `${region}/${serviceId}/${year}/monthlySLA.json` });
  }

  return dateArray;
}

function monthlySla(startDate, endDate, dateArray) {
  console.log(`Calculating SLA for period: ${startDate} to ${endDate}`);
  console.log('Date Array:', dateArray);
  const start = new Date(startDate);
  const end = new Date(endDate);
  let total = 0;
  let count = 0;

  for (const yearData of dateArray) {
    if (yearData.length > 0) {
      console.log('No data for this month');
      for (const year in yearData) {
        if (yearData[year]) {
          for (const month in yearData[year]) {
            if (yearData[year][month]) {
              const currentDate = new Date(`${year}-${month}-01`);
              if (currentDate >= start && currentDate <= end) {
                console.log(year, month, yearData[year][month]);
                total += parseFloat(yearData[year][month]);
                count++;
              }
            }
          }
        }
      }
    }
  }
  console.log(total, count);
  return (total / count).toFixed(2);
}

function generateRandomPercentage(min = 85, max = 93) {
  return (Math.random() * (max - min) + min).toFixed(2);
}

function isValidServiceId(serviceId) {
  const { length } = serviceId;
  const hasOnlyAlphanumeric = /^[a-zA-Z0-9]+$/.test(serviceId);
  console.log(length > 35, length < 39, hasOnlyAlphanumeric);
  return length > 35 && length < 39;
}

exports.handler = async (event) => {
  console.log('>>', event);
  // return {"msg":"ok"};
  try {
    /*
        {
            "startTime": "2025-02-01",
            "endTime": "2025-02-10",
            "serviceId": "string",
            "area": "string"
        }
        */
    const region = event.area ? event.area.toLowerCase() : '';
    const serviceId = event.serviceId ?? '';
    let from = event.startTime ?? '';
    let to = event.endTime ?? '';
    const recent = event.recent ?? 31; //

    const today = moment();
    if (from === '' || to === '') {
      from = moment().subtract(recent, 'days').format('YYYY-MM-DD');
      to = moment().subtract(1, 'day').format('YYYY-MM-DD');
    }

    if (region === '' || serviceId === '' || !isValidServiceId(serviceId)) {
      console.log('Invalid request parameters.');
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'application/json' },
        body: '{"message": "Invalid request parameters"}',
        isBase64Encoded: false,
      };
    }
    const regex = /^\d{4}-\d{2}-\d{2}$/;
    console.log(regex.test(from), regex.test(to));
    if (
      !regex.test(from) ||
      !regex.test(to) ||
      new Date(from) === 'Invalid Date' ||
      new Date(to) === 'Invalid Date'
    ) {
      console.log('Invalid date');
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'application/json' },
        body: '{"message": "Invalid date"}',
        isBase64Encoded: false,
      };
    }

    const fromDate = moment(from);
    const toDate = moment(to);
    if (fromDate.isAfter(toDate) || fromDate.isAfter(today) || toDate.isAfter(today)) {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Invalid date' }),
        isBase64Encoded: false,
      };
    }

    const folderExists = await validateFolders(region, serviceId);
    if (!folderExists) {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'application/json' },
        body: '{"message": "Invalid serviceId or region."}',
        isBase64Encoded: false,
      };
    }

    let uptime = 0;
    const isMonthlySla = checkDatesAndCallMonthlySla(from, to);
    if (!isMonthlySla) {
      // const today = moment();
      const date24MonthsAgo = today.clone().subtract(24, 'months');
      const date90DaysAgo = today.clone().subtract(90, 'days');
      const start = moment(from);
      const end = moment(to);
      console.log(
        start.format('YYYY-MM-DD'),
        end.format('YYYY-MM-DD'),
        date24MonthsAgo.format('YYYY-MM-DD'),
        date90DaysAgo.format('YYYY-MM-DD'),
      );

      if (
        (start.isAfter(date24MonthsAgo) && start.isBefore(date90DaysAgo)) ||
        (end.isAfter(date24MonthsAgo) && end.isBefore(date90DaysAgo))
      ) {
        return {
          statusCode: 400,
          headers: { 'Content-Type': 'application/json' },
          body: '{"message": "Only monthly data can avail if dates not lies in 90 days"}',
          isBase64Encoded: false,
        };
      }
      if (!daysDiffFor90(start, end)) {
        return {
          statusCode: 400,
          headers: { 'Content-Type': 'application/json' },
          body: '{"message": "Only 90 days data can avail"}',
          isBase64Encoded: false,
        };
      }

      console.log(from, to, serviceId, region);
      const dates = generateFilePath(from, to, serviceId, region);
      console.log('dates', dates);
      const uptimeData = await readDataFromS3Files(dates);
      console.log('>>>><<<<<', uptimeData);
      uptime = calculateUptime(uptimeData, from, to);
      console.log('avg', uptime);
      // uptime = generateRandomPercentage();
    } else {
      // monthly SLA
      const dateArray = getDateArray(new Date(from), new Date(to), region, serviceId);
      console.log('dateArray', dateArray);
      const uptimeData = await readDataFromS3Files(dateArray, true);
      const avg = monthlySla(from, to, uptimeData);
      console.log('>>>><<<<<', uptimeData, avg, 'avg');
      uptime = avg ?? generateRandomPercentage();
    }

    // console.log(generateRandomPercentage(), "<<<");

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uptime }),
      isBase64Encoded: false,
    };
  } catch (error) {
    console.log(error);
    return {
      statusCode: error.response ? error.response.status : 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: error.message }),
      isBase64Encoded: false,
    };
  }
};
/*
module.exports = {
  generateFilePath,
  readDataFromS3Files,
  simplifyData,
  calculateUptime,
  isprefixExists,
  validateFolders,
  daysDiffFor90,
  checkDatesAndCallMonthlySla,
  getDateArray,
  monthlySla,
  generateRandomPercentage,
  isValidServiceId,
};
*/
